/**
 * profiles.ts — REST routes for LeetCode profile data
 *
 * GET /api/profiles/:username
 *
 * Serves profile data entirely from the DB (leetcode_profiles + solved_problems).
 * Falls back to a live LeetCode fetch only when the username has never been
 * polled before, then stores the result so subsequent requests are DB-only.
 *
 * The `following` field is parsed from the cached followingJson column.
 *
 * GET /api/profiles/:username/db-summary
 *
 * DB-only read. Never touches the live LeetCode API, never inserts into
 * leetcode_profiles. Returns null (404) if the user hasn't been crawled yet.
 * Used by the leaderboard to show the viewer's own row without polluting the
 * global profiles table.
 */

import { Router, type IRouter } from "express";

import {
  db,
  solvedProblemsTable,
  leetcodeProfilesTable,
  sql,
  eq,
  desc,
  gte,
  lt,
  and,
  type LeetcodeProfile,
} from "@workspace/db";
import {
  GetLeetcodeProfileParams,
  GetLeetcodeProfileResponse,
  GetDbProfileSummaryResponse,
  GetProfileHeatmapParams,
  GetProfileHeatmapResponse,
} from "@workspace/api-zod";
import { getLeetCodeProfile, getLeetCodeFollowing } from "../lib/leetcode";
import { requireAuth } from "../lib/auth";
import { leetcodeLimiter } from "../lib/rateLimit";
import { serializeDates } from "../lib/serialize";
import { isTracked } from "../lib/poller";
import { getStreak } from "../lib/streak";
import posthog from "../lib/posthog";
import type { LCFollowingEntry } from "../lib/leetcode";

const router: IRouter = Router();

/**
 * Fetches a profile live from LeetCode and upserts it into leetcode_profiles.
 * Returns null if LeetCode has no such user or can't be reached.
 */
async function fetchAndSaveProfile(
  username: string,
): Promise<LeetcodeProfile | null> {
  const [live, following] = await Promise.all([
    getLeetCodeProfile(username),
    getLeetCodeFollowing(username, 30),
  ]);
  if (!live) return null;

  const values = {
    displayName: live.realName ?? null,
    avatarUrl: live.userAvatar ?? null,
    totalSolved: live.totalSolved ?? null,
    easySolved: live.easySolved ?? null,
    mediumSolved: live.mediumSolved ?? null,
    hardSolved: live.hardSolved ?? null,
    followingJson: following.length ? JSON.stringify(following) : null,
    lastPolledAt: new Date(),
    updatedAt: new Date(),
  };
  const [saved] = await db
    .insert(leetcodeProfilesTable)
    .values({ username, ...values })
    .onConflictDoUpdate({
      target: leetcodeProfilesTable.username,
      set: values,
    })
    .returning();
  return saved;
}

router.get(
  "/profiles/:username",
  requireAuth,
  async (req, res, next): Promise<void> => {
    const rawUsername = Array.isArray(req.params.username)
      ? req.params.username[0]
      : req.params.username;

    const params = GetLeetcodeProfileParams.safeParse({
      username: rawUsername,
    });
    if (!params.success) {
      res.status(400).json({ error: "Invalid username" });
      return;
    }

    const { username } = params.data;

    // 1. Try the shared profile cache first
    const [cachedProfile] = await db
      .select()
      .from(leetcodeProfilesTable)
      .where(eq(leetcodeProfilesTable.username, username))
      .limit(1);

    res.locals.username = username;
    res.locals.cachedProfile = cachedProfile ?? null;
    next();
  },
  leetcodeLimiter, // skipped when the profile is cached
  async (req, res): Promise<void> => {
    const username: string = res.locals.username;
    let profileData: LeetcodeProfile | null = res.locals.cachedProfile;

    // 2. If no cache entry exists yet, do a live fetch and persist it
    if (!profileData) {
      profileData = await fetchAndSaveProfile(username);
      if (!profileData) {
        res.status(404).json({ error: "LeetCode profile not found" });
        return;
      }
    }

    // 3. Parse the cached following list (stored as JSON string)
    let following: LCFollowingEntry[] = [];
    if (profileData.followingJson) {
      try {
        following = JSON.parse(profileData.followingJson) as LCFollowingEntry[];
      } catch {
        following = [];
      }
    }

    // 4. Fetch stored solved problems from our DB (most recent 20)
    const recentProblems = await db
      .select()
      .from(solvedProblemsTable)
      .where(eq(solvedProblemsTable.leetcodeUsername, username))
      .orderBy(desc(solvedProblemsTable.solvedAt))
      .limit(20);

    res.json(
      GetLeetcodeProfileResponse.parse(
        serializeDates({
          leetcodeUsername: profileData.username,
          displayName: profileData.displayName ?? null,
          avatarUrl: profileData.avatarUrl ?? null,
          totalSolved: profileData.totalSolved ?? null,
          easySolved: profileData.easySolved ?? null,
          mediumSolved: profileData.mediumSolved ?? null,
          hardSolved: profileData.hardSolved ?? null,
          recentProblems,
          following,
          streak: await getStreak(username),
        }),
      ),
    );

    posthog.capture({
      distinctId: (req as any).userId as string,
      event: "Profile Viewed",
      properties: {
        viewedUsername: username,
      },
    });
  },
);

/**
 * GET /api/profiles/:username/db-summary
 *
 * DB-only lookup — never calls the LeetCode API, never inserts a row.
 * Returns 404 if the username hasn't been crawled yet.
 * Accepts ?period=day|week|month|year|all (default: week) to return
 * solvedInPeriod alongside the basic profile data.
 */
router.get(
  "/profiles/:username/db-summary",
  requireAuth,
  async (req, res): Promise<void> => {
    const rawUsername = Array.isArray(req.params.username)
      ? req.params.username[0]
      : req.params.username;

    const username = rawUsername?.trim().toLowerCase();
    if (!username) {
      res.status(400).json({ error: "Invalid username" });
      return;
    }

    // Read profile from cache — no live fetch, no write
    const [cachedProfile] = await db
      .select()
      .from(leetcodeProfilesTable)
      .where(eq(leetcodeProfilesTable.username, username))
      .limit(1);

    if (!cachedProfile) {
      res.status(404).json({ error: "Not in database yet" });
      return;
    }

    // Compute period start
    const period = (req.query.period as string) ?? "week";
    const now = new Date();
    let periodStart: Date | null = null;
    let periodEnd: Date | null = null;

    if (period === "day") {
      periodStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
    } else if (typeof period === "string" && period.startsWith("week-")) {
      const datePart = period.replace("week-", "");
      const parsed = new Date(datePart);
      if (!isNaN(parsed.getTime())) {
        periodStart = new Date(
          Date.UTC(
            parsed.getUTCFullYear(),
            parsed.getUTCMonth(),
            parsed.getUTCDate(),
          ),
        );
        periodEnd = new Date(periodStart);
        periodEnd.setUTCDate(periodEnd.getUTCDate() + 7);
      }
    } else if (period === "week") {
      const startOfToday = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      periodStart = new Date(startOfToday);
      const day = periodStart.getUTCDay();
      const diff = day === 0 ? 6 : day - 1; // if Sunday, go back 6 to Monday
      periodStart.setUTCDate(periodStart.getUTCDate() - diff);
    }
    // period === "all" → periodStart stays null → count all

    const dateFilters = [];
    if (periodStart) {
      dateFilters.push(gte(solvedProblemsTable.solvedAt, periodStart));
    }
    if (periodEnd) {
      dateFilters.push(lt(solvedProblemsTable.solvedAt, periodEnd));
    }

    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(solvedProblemsTable)
      .where(
        dateFilters.length > 0
          ? and(
              eq(solvedProblemsTable.leetcodeUsername, username),
              ...dateFilters,
            )
          : eq(solvedProblemsTable.leetcodeUsername, username),
      );

    const solvedInPeriod = countRows[0]?.count ?? 0;

    // Fetch recent solved slugs (up to 100) so the dashboard can mark solved tick
    // without requiring the viewer to follow themselves
    const recentSlugRows = await db
      .select({ problemSlug: solvedProblemsTable.problemSlug })
      .from(solvedProblemsTable)
      .where(eq(solvedProblemsTable.leetcodeUsername, username))
      .orderBy(desc(solvedProblemsTable.solvedAt))
      .limit(100);

    const recentSlugs = recentSlugRows.map((r) => r.problemSlug.toLowerCase());

    res.json(
      GetDbProfileSummaryResponse.parse(
        serializeDates({
          leetcodeUsername: cachedProfile.username,
          displayName: cachedProfile.displayName ?? null,
          avatarUrl: cachedProfile.avatarUrl ?? null,
          totalSolved: cachedProfile.totalSolved ?? null,
          solvedInPeriod,
          inDatabase: true,
          recentSlugs,
          currentStreak: (await getStreak(username)).current,
        }),
      ),
    );

    posthog.capture({
      distinctId: (req as any).userId as string,
      event: "Profile Summary Viewed",
      properties: {
        viewedUsername: username,
        period,
      },
    });
  },
);

/**
 * POST /api/profiles/:username/save
 *
 * One-shot fetch from LeetCode and upsert into leetcode_profiles.
 * Does NOT create a follow row — the user won't be added to the global
 * polling pool. This lets a viewer seed their own profile so the
 * /db-summary endpoint can return data without making them "followed".
 */
router.post(
  "/profiles/:username/save",
  requireAuth,
  leetcodeLimiter,
  async (req, res): Promise<void> => {
    const rawUsername = Array.isArray(req.params.username)
      ? req.params.username[0]
      : req.params.username;

    const username = rawUsername?.trim().toLowerCase();
    if (!username) {
      res.status(400).json({ error: "Invalid username" });
      return;
    }

    // The poller maintains tracked profiles. Moving their counts here, without
    // storing the solves behind them, would hide those solves from it.
    const [stored] = await db
      .select()
      .from(leetcodeProfilesTable)
      .where(eq(leetcodeProfilesTable.username, username))
      .limit(1);
    const saved =
      stored && (await isTracked(username))
        ? stored
        : await fetchAndSaveProfile(username);
    if (!saved) {
      res.status(404).json({ error: "LeetCode profile not found" });
      return;
    }

    res.json(
      GetDbProfileSummaryResponse.parse(
        serializeDates({
          leetcodeUsername: saved.username,
          displayName: saved.displayName ?? null,
          avatarUrl: saved.avatarUrl ?? null,
          totalSolved: saved.totalSolved ?? null,
          solvedInPeriod: 0,
          inDatabase: true,
          recentSlugs: [],
        }),
      ),
    );

    posthog.capture({
      distinctId: (req as any).userId as string,
      event: "Profile Saved",
      properties: {
        savedUsername: username,
      },
    });
  },
);

/**
 * GET /api/profiles/:username/heatmap
 *
 * Returns daily solve counts for the last 365 days.
 */
router.get(
  "/profiles/:username/heatmap",
  requireAuth,
  async (req, res): Promise<void> => {
    const { username } = GetProfileHeatmapParams.parse(req.params);

    // Days are UTC, whatever the server's or the database's time zone
    const oneYearAgo = new Date();
    oneYearAgo.setUTCDate(oneYearAgo.getUTCDate() - 365);
    oneYearAgo.setUTCHours(0, 0, 0, 0);
    const date = sql<string>`(${solvedProblemsTable.solvedAt} at time zone 'UTC')::date::text`;

    const results = await db
      .select({
        date,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(solvedProblemsTable)
      .where(
        and(
          eq(solvedProblemsTable.leetcodeUsername, username),
          gte(solvedProblemsTable.solvedAt, oneYearAgo),
        ),
      )
      .groupBy(date)
      .orderBy(date);

    res.json(GetProfileHeatmapResponse.parse(results));
  },
);

export default router;
