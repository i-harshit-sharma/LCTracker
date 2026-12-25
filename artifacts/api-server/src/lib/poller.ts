/**
 * poller.ts — Background polling worker for LeetCode submissions
 *
 * This module implements the core polling loop that:
 *   1. Loads all unique LeetCode usernames that at least one user follows, that
 *      a user has verified as their own, or that take part in a challenge
 *   2. For each username, fetches the last N accepted submissions from LeetCode
 *   3. Compares against what we already have in solved_problems
 *   4. Persists any new solved problems to the DB
 *   5. Sends in-app notifications to every follower of that username
 *   6. Upserts cached profile metadata into leetcode_profiles (shared across all followers)
 *
 * The poller runs on an interval set by POLL_INTERVAL_MS (default: 5 minutes).
 * Between each individual user request we insert INTER_USER_DELAY_MS (3 s) of
 * sleep to avoid hammering LeetCode's rate limits.
 *
 * backfillUserProblems() is exported separately so the follow route can seed
 * a newly followed user's historical solved problems at follow time.
 */

import {
  db,
  followsTable,
  leetcodeProfilesTable,
  solvedProblemsTable,
  notificationsTable,
  scannerMetadataTable,
  userPreferencesTable,
  eq,
  inArray,
  and,
} from "@workspace/db";

import {
  getRecentAcceptedSubmissions,
  getLeetCodeProfile,
  getLeetCodeFollowing,
  getProblemDifficulty,
  getSubmissionDetails,
  getLatestSubmissionId,
  LeetCodeAuthError,
  sleep,
  INTER_USER_DELAY_MS,
  type LCFollowingEntry,
  type LCProfile,
  type LCSubmission,
} from "./leetcode";
import { announceChallenges, getChallengeUsernames } from "./challenges";
import { logger } from "./logger";
import { sendPushNotificationsForUser } from "./pushNotification";
import posthog from "./posthog";

/** How often we run a full poll cycle, in milliseconds */
const POLL_INTERVAL_MS = Number(
  process.env.POLL_INTERVAL_MS ?? 15 * 60 * 1_000,
);

/** Only notify about problems solved in the last 10 minutes */
const NOTIFICATION_THRESHOLD_MS = 10 * 60 * 1_000;

let pollerTimer: ReturnType<typeof setTimeout> | null = null;
let isRunning = false;
let lastRunAt: Date | null = null;
let lastRunDurationMs: number | null = null;

interface VerifiedUser {
  userId: string;
  leetcodeUsername: string;
}

/**
 * Loads everyone whose solves we track: usernames someone follows, the verified
 * users themselves, and participants of open challenges (who may have been
 * unfollowed since). Usernames are lowercase and unique.
 */
async function getTrackedUsers(): Promise<{
  usernames: string[];
  verifiedUsers: VerifiedUser[];
}> {
  const followRows = await db
    .selectDistinct({ leetcodeUsername: followsTable.leetcodeUsername })
    .from(followsTable);
  const verifiedRows = await db
    .select({
      userId: userPreferencesTable.userId,
      leetcodeUsername: userPreferencesTable.leetcodeUsername,
    })
    .from(userPreferencesTable)
    .where(eq(userPreferencesTable.isVerified, true));

  const verifiedUsers = verifiedRows.flatMap((r) =>
    r.leetcodeUsername
      ? [
          {
            userId: r.userId,
            leetcodeUsername: r.leetcodeUsername.toLowerCase(),
          },
        ]
      : [],
  );
  const usernames = new Set([
    ...followRows.map((r) => r.leetcodeUsername.toLowerCase()),
    ...verifiedUsers.map((u) => u.leetcodeUsername),
    ...(await getChallengeUsernames()),
  ]);
  return { usernames: [...usernames], verifiedUsers };
}

/** Whether the poller keeps this username's solves and profile up to date. */
export async function isTracked(username: string): Promise<boolean> {
  return (await getTrackedUsers()).usernames.includes(username);
}

/** Removes verification from users whose LeetCode profile became private. */
async function unverifyPrivateUsers(users: VerifiedUser[]): Promise<void> {
  for (const user of users) {
    logger.info(
      { username: user.leetcodeUsername, userId: user.userId },
      "Verified user profile has become private. Unverifying user.",
    );
    await db
      .update(userPreferencesTable)
      .set({
        isVerified: false,
        verificationToken: null,
        updatedAt: new Date(),
      })
      .where(eq(userPreferencesTable.userId, user.userId));

    posthog.capture({
      distinctId: user.userId,
      event: "User Unverified",
      properties: {
        leetcodeUsername: user.leetcodeUsername,
        reason: "private_profile",
      },
    });
  }
}

/**
 * Runs a single complete poll cycle across all tracked LeetCode usernames.
 * Safe to call manually (e.g. from tests or admin endpoints).
 */
export async function runPollCycle(): Promise<void> {
  if (isRunning) {
    logger.warn("Poll cycle already in progress — skipping this tick");
    return;
  }
  isRunning = true;
  lastRunAt = new Date();
  logger.info("Starting LeetCode poll cycle");

  const startTime = Date.now();
  posthog.capture({
    distinctId: "api-server",
    event: "Poll Cycle Started",
  });

  try {
    // 1. Poll every tracked username
    const { usernames, verifiedUsers } = await getTrackedUsers();
    logger.info({ count: usernames.length }, "Polling LeetCode usernames");

    for (const username of usernames) {
      try {
        const profile = await getLeetCodeProfile(username);
        if (profile) {
          if (profile.isPrivate) {
            await unverifyPrivateUsers(
              verifiedUsers.filter((u) => u.leetcodeUsername === username),
            );
          }
          await pollUser(username, profile);
        } else {
          // Without the new counts, solves stored now would be counted again
          // next time, as "Private" ones
          logger.warn(
            { username },
            "Profile unavailable — skipping this cycle",
          );
        }
      } catch (err) {
        logger.error({ err, username }, "Unhandled error polling user");
      }
      // Throttle: wait between users to respect LeetCode rate limits
      await sleep(INTER_USER_DELAY_MS);
    }

    // 1.5 Tell challenge participants about a new leader or a result
    try {
      await announceChallenges(new Date(startTime));
    } catch (err) {
      logger.error({ err }, "Failed to announce challenges");
    }

    // 2. Run the global brute-force scanner to catch missing private solves
    try {
      await runGlobalScanner();
    } catch (err) {
      if (err instanceof LeetCodeAuthError) {
        // Already handled/captured in PostHog
      } else {
        logger.error({ err }, "Unhandled error in global scanner");
      }
    }

    logger.info("Poll cycle complete");
    lastRunDurationMs = Date.now() - startTime;
    posthog.capture({
      distinctId: "api-server",
      event: "Poll Cycle Completed",
      properties: {
        durationMs: Date.now() - startTime,
        usernamesCount: usernames.length,
      },
    });
  } catch (err) {
    posthog.capture({
      distinctId: "api-server",
      event: "Poll Cycle Failed",
      properties: {
        error: err instanceof Error ? err.message : String(err),
      },
    });
    throw err;
  } finally {
    isRunning = false;
  }
}

/**
 * Polls a single LeetCode username:
 *   - Fetches recent accepted submissions
 *   - Stores new ones and fires notifications to all followers
 *   - Upserts shared profile metadata into leetcode_profiles table
 *
 * `profile` must be fetched before this is called, i.e. before the submissions.
 * The other way round, a solve landing in between raises the count without
 * being in the list, and would be recorded as "Private".
 *
 * `found` adds a submission the scanner found that may not be in the list.
 */
async function pollUser(
  username: string,
  profile: LCProfile,
  found: LCSubmission[] = [],
): Promise<void> {
  const rawSubmissions = await getRecentAcceptedSubmissions(username, 20);

  // The stored profile counts are the baseline for spotting new solves. If the
  // submissions fetch failed, leave that baseline alone so the next cycle still
  // sees the increase, instead of recording real solves as "Private" ones.
  if (!rawSubmissions) {
    logger.warn({ username }, "Submissions unavailable — skipping this cycle");
    return;
  }

  const [oldProfile] = await db
    .select()
    .from(leetcodeProfilesTable)
    .where(eq(leetcodeProfilesTable.username, username))
    .limit(1);

  // Nothing stored for someone who has solved problems: they are new here, or
  // an earlier backfill failed. Load their history instead of looking for news.
  if (oldProfile?.totalSolved !== 0) {
    const [anySolve] = await db
      .select({ id: solvedProblemsTable.id })
      .from(solvedProblemsTable)
      .where(eq(solvedProblemsTable.leetcodeUsername, username))
      .limit(1);
    if (!anySolve) {
      await backfillUserProblems(username);
      return;
    }
  }

  const following = await getLeetCodeFollowing(username, 30);

  // 1. De-duplicate submissions by titleSlug early (keep most recent)
  const submissions = deDuplicateSubmissions([...rawSubmissions, ...found]);

  // 2. Check which slugs we've already stored (to find genuinely new ones)
  const slugs = submissions.map((s) => s.titleSlug);
  const existing =
    slugs.length > 0
      ? await db
          .select({ problemSlug: solvedProblemsTable.problemSlug })
          .from(solvedProblemsTable)
          .where(
            and(
              eq(solvedProblemsTable.leetcodeUsername, username),
              inArray(solvedProblemsTable.problemSlug, slugs),
            ),
          )
      : [];

  const existingSlugs = new Set(existing.map((r) => r.problemSlug));
  const newSubmissions = submissions.filter(
    (s) => !existingSlugs.has(s.titleSlug),
  );

  // Identify "Unknown" solves if profile counts increased more than the submissions we found
  const allNewSubmissions: LCSubmission[] = [];

  if (oldProfile) {
    const diffs = [
      { key: "easySolved" as const, difficulty: "Easy" },
      { key: "mediumSolved" as const, difficulty: "Medium" },
      { key: "hardSolved" as const, difficulty: "Hard" },
    ];

    // Fetch difficulties for the new public submissions so we can compare counts
    const newWithDiff = await Promise.all(
      newSubmissions.map(async (s) => ({
        ...s,
        difficulty: await getProblemDifficulty(s.titleSlug),
      })),
    );

    // Public solves whose difficulty lookup failed. They explain a count increase
    // better than an invented "Private" solve does, so use them up first.
    const unresolved = newWithDiff
      .filter((s) => !diffs.some((d) => d.difficulty === s.difficulty))
      .sort((a, b) => Number(b.timestamp) - Number(a.timestamp));

    for (const { key, difficulty } of diffs) {
      const newVal = profile[key];
      const oldVal = oldProfile[key];

      // If counts are available (not null), use them to budget how many solves we accept
      if (newVal !== null && oldVal !== null) {
        const delta = newVal - oldVal;
        const matchingPublic = newWithDiff
          .filter((s) => s.difficulty === difficulty)
          .sort((a, b) => Number(b.timestamp) - Number(a.timestamp));

        if (delta > 0) {
          // Take up to 'delta' most recent public submissions for this difficulty
          const accepted = matchingPublic.slice(0, delta);
          accepted.push(...unresolved.splice(0, delta - accepted.length));
          allNewSubmissions.push(...accepted);

          // If delta > accepted, it means there are solves we can't see (private or hidden)
          const unknownCount = delta - accepted.length;
          if (unknownCount > 0) {
            logger.info(
              { username, difficulty, unknownCount },
              "Detected unknown solves via profile count",
            );
            for (let i = 0; i < unknownCount; i++) {
              const ts = Math.floor(Date.now() / 1000);
              allNewSubmissions.push({
                id: `private-${difficulty.toLowerCase()}-${ts}-${i}`,
                title: `Private ${difficulty} Problem`,
                titleSlug: `private-${difficulty.toLowerCase()}-${ts}-${i}`,
                timestamp: ts.toString(),
              });
            }
          }
        } else if (matchingPublic.length > 0) {
          // Profile count didn't increase, but we found "new" submissions in the list.
          // These must be resubmissions of problems solved before our history began.
          logger.debug(
            { username, difficulty, found: matchingPublic.length },
            "Ignoring resubmissions as profile count did not increase",
          );
        }
      } else {
        // Profile stats are hidden/null (private user), fall back to accepting all detected public solves
        allNewSubmissions.push(
          ...newWithDiff.filter((s) => s.difficulty === difficulty),
        );
      }
    }
  } else {
    // No old profile to compare against, or user is completely new.
    // Accept all new public submissions detected.
    allNewSubmissions.push(...newSubmissions);
  }

  // 3. Persist new solves and the new profile counts
  const rows = await buildSolveRows(username, allNewSubmissions);
  await saveSolvesAndProfile(username, rows, profile, following);

  if (!rows.length) {
    logger.debug({ username }, "No new solved problems detected");
    return;
  }

  logger.info(
    { username, count: allNewSubmissions.length },
    "New solved problems detected",
  );

  posthog.capture({
    distinctId: username,
    event: "New Solved Problems Detected",
    properties: {
      count: allNewSubmissions.length,
      problems: allNewSubmissions.map((s) => s.title),
    },
  });

  // 4. Filter for "recent" problems to notify about
  const now = Date.now();
  const recentRows = rows.filter(
    (r) => now - r.solvedAt.getTime() <= NOTIFICATION_THRESHOLD_MS,
  );

  if (!recentRows.length) {
    logger.debug(
      { username },
      "New problems stored but none are recent enough for notifications",
    );
    return;
  }

  // 5. Fetch all Clerk user IDs that follow this username
  const followers = await db
    .select({ userId: followsTable.userId })
    .from(followsTable)
    .where(eq(followsTable.leetcodeUsername, username));

  if (!followers.length) return;

  // 6. Create an in-app notification for each follower × each recent problem
  const notifications = [];
  for (const row of recentRows) {
    for (const follower of followers) {
      notifications.push({
        userId: follower.userId,
        message: `${username} solved "${row.problemTitle}"`,
        type: "solve" as const,
        leetcodeUsername: username,
        problemTitle: row.problemTitle,
        problemSlug: row.problemSlug,
        difficulty: row.difficulty,
        submissionId: row.submissionId,
        read: false,
        solvedAt: row.solvedAt,
      });
    }
  }

  await db.insert(notificationsTable).values(notifications);

  logger.info(
    { username, followers: followers.length, problems: recentRows.length },
    "Notifications dispatched",
  );

  posthog.capture({
    distinctId: username,
    event: "Notifications Dispatched",
    properties: {
      followersCount: followers.length,
      problemsCount: recentRows.length,
    },
  });

  // 7. Send browser push notifications to opted-in followers
  //    One push per follower, summarising all newly solved problems in a single message.
  //    If a user solved multiple problems we list up to 2 titles, then "and N more".
  const problemTitles = recentRows.map((r) => r.problemTitle);
  const previewTitles =
    problemTitles.length <= 2
      ? problemTitles.join(" & ")
      : `${problemTitles.slice(0, 2).join(", ")} and ${problemTitles.length - 2} more`;

  // Use the first problem's slug for the click-through URL
  const firstSlug = recentRows[0]?.problemSlug ?? "";

  await Promise.all(
    followers.map((follower) =>
      sendPushNotificationsForUser(follower.userId, {
        title: `🔥 ${username} just solved a problem!`,
        body: `"${previewTitles}" — try it yourself!`,
        url: firstSlug
          ? `https://leetcode.com/problems/${firstSlug}/`
          : "https://leetcode.com/",
        icon: "/logo.svg",
      }),
    ),
  );
}

/**
 * De-duplicates a list of submissions by titleSlug, keeping the one with
 * the highest timestamp.
 */
function deDuplicateSubmissions(submissions: LCSubmission[]): LCSubmission[] {
  const map = new Map<string, LCSubmission>();
  for (const s of submissions) {
    const existing = map.get(s.titleSlug);
    if (!existing || Number(s.timestamp) > Number(existing.timestamp)) {
      map.set(s.titleSlug, s);
    }
  }
  return Array.from(map.values());
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolves difficulty for each submission and builds its solved_problems row. */
async function buildSolveRows(
  username: string,
  newSubmissions: LCSubmission[],
) {
  const CHUNK_SIZE = 10;
  const rows = [];

  for (let i = 0; i < newSubmissions.length; i += CHUNK_SIZE) {
    const chunk = newSubmissions.slice(i, i + CHUNK_SIZE);
    const chunkRows = await Promise.all(
      chunk.map(async (s) => {
        let difficulty: string;
        if (s.titleSlug.startsWith("private-")) {
          // Extract "Easy", "Medium", or "Hard" from "private-easy-..."
          const part = s.titleSlug.split("-")[1];
          difficulty = part.charAt(0).toUpperCase() + part.slice(1);
        } else {
          difficulty = await getProblemDifficulty(s.titleSlug);
        }

        return {
          leetcodeUsername: username,
          problemSlug: s.titleSlug,
          problemTitle: s.title,
          difficulty,
          submissionId: s.id,
          solvedAt: new Date(Number(s.timestamp) * 1_000),
        };
      }),
    );
    rows.push(...chunkRows);
  }

  return rows;
}

/**
 * Saves new solves together with the profile counts they were worked out from.
 * If either fails, neither is saved, and the next cycle detects the same solves
 * again. Skips duplicate solves via ON CONFLICT DO NOTHING.
 */
async function saveSolvesAndProfile(
  username: string,
  rows: Awaited<ReturnType<typeof buildSolveRows>>,
  profile: LCProfile,
  following?: LCFollowingEntry[], // left as stored when omitted
): Promise<void> {
  const counts = {
    displayName: profile.realName ?? null,
    avatarUrl: profile.userAvatar ?? null,
    totalSolved: profile.totalSolved ?? null,
    easySolved: profile.easySolved ?? null,
    mediumSolved: profile.mediumSolved ?? null,
    hardSolved: profile.hardSolved ?? null,
    ...(following && {
      followingJson: following.length ? JSON.stringify(following) : null,
    }),
    lastPolledAt: new Date(),
    updatedAt: new Date(),
  };

  await db.transaction(async (tx) => {
    if (rows.length > 0) {
      await tx.insert(solvedProblemsTable).values(rows).onConflictDoNothing();
    }
    await tx
      .insert(leetcodeProfilesTable)
      .values({ username, ...counts })
      .onConflictDoUpdate({
        target: leetcodeProfilesTable.username,
        set: counts,
      });
  });
}

/**
 * Backfills a newly tracked user's solved problems into the DB.
 *
 * Strategy:
 *   1. Fetch the user's public profile to get their `totalSolved` count.
 *   2. Request exactly `totalSolved + BUFFER` accepted submissions from LeetCode
 *      so we capture every problem they have ever solved (not just the last 100).
 *   3. Persist only the ones not already in the DB — no notifications, because
 *      these are historical solves the follower already knew about.
 *   4. Save the profile counts too, so the next poll does not mistake the solves
 *      stored here for new ones.
 *
 * Called when someone is followed or verified, and by the poller for tracked
 * users with no stored solves.
 */
export async function backfillUserProblems(username: string): Promise<void> {
  logger.info({ username }, "Backfilling solved problems");

  // Step 1 — learn how many problems the user has solved so we request them all
  const profile = await getLeetCodeProfile(username);
  if (!profile) {
    throw new Error(`Could not fetch the profile of ${username}`);
  }
  const totalSolved = profile.totalSolved ?? 0;

  // Add a small buffer in case submissions arrive between profile fetch and AC list fetch
  const limit = Math.max(totalSolved + 10, 20);

  logger.info(
    { username, totalSolved, limit },
    "Fetching full submission history",
  );

  const rawSubmissions = await getRecentAcceptedSubmissions(username, limit);
  if (!rawSubmissions) {
    // Carrying on would record the user's whole history as "Private" solves
    throw new Error(`Could not fetch submissions for ${username}`);
  }
  // Step 2 — filter out slugs already stored in the DB
  const submissions = deDuplicateSubmissions(rawSubmissions);
  const slugs = submissions.map((s) => s.titleSlug);
  const existing =
    slugs.length > 0
      ? await db
          .select({ problemSlug: solvedProblemsTable.problemSlug })
          .from(solvedProblemsTable)
          .where(
            and(
              eq(solvedProblemsTable.leetcodeUsername, username),
              inArray(solvedProblemsTable.problemSlug, slugs),
            ),
          )
      : [];

  const existingSlugs = new Set(existing.map((r) => r.problemSlug));
  const newSubmissions = submissions.filter(
    (s) => !existingSlugs.has(s.titleSlug),
  );

  // Identify "Unknown" solves for backfill (if profile counts > found submissions)
  const allSubmissions = [...newSubmissions];
  if (profile) {
    const diffs = [
      { key: "easySolved" as const, difficulty: "Easy" },
      { key: "mediumSolved" as const, difficulty: "Medium" },
      { key: "hardSolved" as const, difficulty: "Hard" },
    ];

    // We need to know which problems we ALREADY have to accurately count the gap
    const dbSolves = await db
      .select({
        difficulty: solvedProblemsTable.difficulty,
        slug: solvedProblemsTable.problemSlug,
      })
      .from(solvedProblemsTable)
      .where(eq(solvedProblemsTable.leetcodeUsername, username));

    const newWithDiff = await Promise.all(
      newSubmissions.map(async (s) => ({
        ...s,
        difficulty: await getProblemDifficulty(s.titleSlug),
      })),
    );

    for (const { key, difficulty } of diffs) {
      const targetCount = profile[key] ?? 0;
      const currentFoundCount =
        dbSolves.filter((s) => s.difficulty === difficulty).length +
        newWithDiff.filter((s) => s.difficulty === difficulty).length;

      if (targetCount > currentFoundCount) {
        const unknownToAdd = targetCount - currentFoundCount;
        logger.info(
          { username, difficulty, count: unknownToAdd },
          "Adding unknown solves during backfill",
        );
        for (let i = 0; i < unknownToAdd; i++) {
          // For historical backfill, we use Unix epoch 0 so these don't pollute "this week" stats
          const ts = 0;
          allSubmissions.push({
            id: `private-${difficulty.toLowerCase()}-${ts}-${i}`,
            title: `Private ${difficulty} Problem`,
            titleSlug: `private-${difficulty.toLowerCase()}-${ts}-${i}`,
            timestamp: ts.toString(),
          });
        }
      }
    }
  }

  // Step 3 — persist everything that is genuinely new
  const rows = await buildSolveRows(username, allSubmissions);
  await saveSolvesAndProfile(username, rows, profile);
  logger.info(
    { username, stored: rows.length, total: submissions.length },
    "Backfill complete",
  );
}

/**
 * Updates the persistent scanner progress in the database.
 */
async function updateLastScannedId(id: number) {
  await db
    .insert(scannerMetadataTable)
    .values({
      key: "last_scanned_id",
      value: id.toString(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: scannerMetadataTable.key,
      set: {
        value: id.toString(),
        updatedAt: new Date(),
      },
    });
}

/**
 * Global brute-force scanner that checks individual submission IDs.
 * This identifies solves for any tracked user, even if their profile is private.
 */
async function runGlobalScanner(): Promise<void> {
  const sessionToken = process.env.LEETCODE_SESSION;
  const csrfToken = process.env.LEETCODE_CSRF_TOKEN;

  if (!sessionToken || !csrfToken) {
    logger.info(
      "Scanner skipped: LEETCODE_SESSION or LEETCODE_CSRF_TOKEN missing in .env",
    );
    return;
  }

  logger.info("Scanner: Starting global brute-force scan");

  try {
    // 1. Get last scanned ID from DB
    const meta = await db
      .select()
      .from(scannerMetadataTable)
      .where(eq(scannerMetadataTable.key, "last_scanned_id"))
      .limit(1)
      .then((rows) => rows[0]);

    const START_ID_DEFAULT = 1994457170;
    let lastId = meta ? parseInt(meta.value, 10) : START_ID_DEFAULT;

    // 2. Get current latest ID from LeetCode
    const currentMaxId = await getLatestSubmissionId();
    if (!currentMaxId) return;

    if (currentMaxId <= lastId) {
      logger.debug(
        { lastId, currentMaxId },
        "Scanner: No new submissions to scan",
      );
      return;
    }

    const diffTotal = currentMaxId - lastId;
    logger.info(
      { lastId, currentMaxId, totalToScan: diffTotal },
      "Scanner: Starting scan range",
    );

    // 3. Gather every username we track
    const trackedUsernames = new Set((await getTrackedUsers()).usernames);

    if (trackedUsernames.size === 0) {
      logger.info("Scanner: No users are being tracked — skipping scan");
      return;
    }

    // 4. Scan IDs in chunks
    const MAX_IDS_PER_CYCLE = 3000;
    let processedCount = 0;

    for (
      let id = lastId + 1;
      id <= currentMaxId && processedCount < MAX_IDS_PER_CYCLE;
      id++
    ) {
      if (processedCount % 100 === 0) {
        const remaining = currentMaxId - id;
        logger.info(
          {
            id,
            processed: processedCount,
            remaining,
            progress: `${((processedCount / diffTotal) * 100).toFixed(1)}%`,
          },
          "Scanner: Progress check",
        );
      }

      try {
        const details = await getSubmissionDetails(id);
        if (details && details.statusCode === 10) {
          const username = details.user.username.toLowerCase();
          if (trackedUsernames.has(username)) {
            logger.info(
              { id, username, problem: details.question.titleSlug },
              "Scanner: MATCH FOUND!",
            );
            await handleScannerFoundSolve(username, {
              id: id.toString(),
              title: details.question.title,
              titleSlug: details.question.titleSlug,
              timestamp: details.timestamp.toString(),
            });
          }
        }
      } catch (err) {
        if (err instanceof LeetCodeAuthError) {
          posthog.capture({
            distinctId: "api-server",
            event: "LeetCode Token Expired",
            properties: { error: err.message },
          });
          logger.error({ err }, "Scanner halted: Token expired");
          throw err;
        }
        logger.warn({ id, err }, "Scanner failed to check ID");
      }

      processedCount++;
      // Batch progress update
      if (processedCount % 50 === 0) {
        await updateLastScannedId(id);
      }

      // Speed control: fast catch-up if far behind
      const diff = currentMaxId - id;
      if (diff > 500) {
        await sleep(50); // Catch-up mode
      } else {
        await sleep(200); // Slow mode as we approach real-time
      }
    }

    await updateLastScannedId(lastId + processedCount);
    logger.info({ processedCount }, "Scanner cycle complete");
  } catch (err) {
    if (err instanceof LeetCodeAuthError) throw err;
    logger.error({ err }, "Global scanner loop failed");
  }
}

/**
 * Processes a single solve identified by the global scanner.
 *
 * If a poll already counted it as a "Private" placeholder, fills in that row.
 * Otherwise polls the user with this submission included, so the solve and the
 * profile counts are saved together and it is not counted again later.
 */
async function handleScannerFoundSolve(
  username: string,
  submission: LCSubmission,
): Promise<void> {
  const stored = await db
    .select({
      id: solvedProblemsTable.id,
      problemSlug: solvedProblemsTable.problemSlug,
      submissionId: solvedProblemsTable.submissionId,
      createdAt: solvedProblemsTable.createdAt,
    })
    .from(solvedProblemsTable)
    .where(eq(solvedProblemsTable.leetcodeUsername, username));

  if (stored.some((s) => s.problemSlug === submission.titleSlug)) return;

  // A placeholder can only stand for this solve if it was recorded afterwards
  const difficulty = await getProblemDifficulty(submission.titleSlug);
  const solvedAt = new Date(Number(submission.timestamp) * 1_000);
  const [placeholder] = stored
    .filter(
      (s) =>
        s.submissionId.startsWith(`private-${difficulty.toLowerCase()}-`) &&
        s.createdAt >= solvedAt,
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  if (placeholder) {
    await db
      .update(solvedProblemsTable)
      .set({
        problemSlug: submission.titleSlug,
        problemTitle: submission.title,
        submissionId: submission.id,
        solvedAt,
      })
      .where(eq(solvedProblemsTable.id, placeholder.id));
    return;
  }

  const profile = await getLeetCodeProfile(username);
  if (profile) await pollUser(username, profile, [submission]);
}

/**
 * Starts the background polling loop.
 * Call once at server startup; it schedules itself recursively with setTimeout
 * (not setInterval) so a slow poll cycle can't cause overlapping runs.
 */
export function startPoller(): void {
  logger.info({ intervalMs: POLL_INTERVAL_MS }, "LeetCode poller started");

  const tick = async () => {
    logger.info("Poller: Tick starting...");
    try {
      await runPollCycle();
    } catch (err) {
      // An uncaught rejection here would kill the process and end the loop
      logger.error({ err }, "Poll cycle failed — retrying next tick");
    }
    // Schedule the next tick after the cycle completes (not on a fixed clock)
    pollerTimer = setTimeout(tick, POLL_INTERVAL_MS);
  };

  // Kick off after a short delay so the server can finish booting first
  pollerTimer = setTimeout(tick, 10_000);
}

/** Stops the polling loop (for clean shutdown). */
export function stopPoller(): void {
  if (pollerTimer) {
    clearTimeout(pollerTimer);
    pollerTimer = null;
    logger.info("LeetCode poller stopped");
  }
}

/**
 * Returns the current status of the background poller,
 * including when the next update is scheduled.
 */
export function getPollerStatus() {
  return {
    isRunning,
    lastRunAt,
    lastRunDurationMs,
    pollIntervalMs: POLL_INTERVAL_MS,
  };
}
