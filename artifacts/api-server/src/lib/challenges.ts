/**
 * challenges.ts — Standings and announcements for challenges
 *
 * Scores are computed on read from solved_problems. After each poll cycle,
 * announceChallenges() tells participants about a new leader or the result.
 */

import {
  db,
  challengesTable,
  challengeParticipantsTable,
  leetcodeProfilesTable,
  notificationsTable,
  solvedProblemsTable,
  userPreferencesTable,
  and,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  sql,
  type Challenge,
} from "@workspace/db";

import { logger } from "./logger";
import { sendPushNotificationsForUser } from "./pushNotification";

export interface Score {
  leetcodeUsername: string;
  displayName: string | null;
  avatarUrl: string | null;
  solved: number;
}

export interface Standing extends Score {
  /** Participants with the same score share a rank */
  rank: number;
}

export function rankScores(scores: Score[]): Standing[] {
  return scores
    .map((s) => ({
      ...s,
      rank: 1 + scores.filter((other) => other.solved > s.solved).length,
    }))
    .sort(
      (a, b) =>
        a.rank - b.rank || a.leetcodeUsername.localeCompare(b.leetcodeUsername),
    );
}

/** Everyone in first place. Nobody is until someone has solved a problem. */
function leaders(standings: Standing[]): Standing[] {
  return standings.filter((s) => s.rank === 1 && s.solved > 0);
}

/**
 * The participant who has just taken the lead, if any. Drawing level is not
 * enough: the lead changes hands when someone is ahead alone.
 */
export function findNewLeader(
  standings: Standing[],
  previousLeader: string | null,
): Standing | null {
  const [first, ...tied] = leaders(standings);
  if (!first || tied.length) return null;
  return first.leetcodeUsername === previousLeader ? null : first;
}

const problems = (count: number): string =>
  `${count} problem${count === 1 ? "" : "s"}`;

export function describeResult(name: string, standings: Standing[]): string {
  const winners = leaders(standings);
  if (!winners.length) return `"${name}" ended without any solves`;
  const names = winners.map((w) => w.leetcodeUsername);
  const score = problems(winners[0].solved);
  return names.length === 1
    ? `${names[0]} won "${name}" with ${score}`
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} tied for first in "${name}" with ${score}`;
}

/** Usernames in challenges whose result is still open. */
export async function getChallengeUsernames(): Promise<string[]> {
  const rows = await db
    .selectDistinct({
      leetcodeUsername: challengeParticipantsTable.leetcodeUsername,
    })
    .from(challengeParticipantsTable)
    .innerJoin(
      challengesTable,
      eq(challengesTable.id, challengeParticipantsTable.challengeId),
    )
    .where(isNull(challengesTable.finishedAt));
  return rows.map((r) => r.leetcodeUsername);
}

/** Standings by challenge ID. */
export async function getStandings(
  challengeIds: number[],
): Promise<Map<number, Standing[]>> {
  if (!challengeIds.length) return new Map();

  const rows = await db
    .select({
      challengeId: challengeParticipantsTable.challengeId,
      leetcodeUsername: challengeParticipantsTable.leetcodeUsername,
      displayName: leetcodeProfilesTable.displayName,
      avatarUrl: leetcodeProfilesTable.avatarUrl,
      solved: sql<number>`count(distinct ${solvedProblemsTable.problemSlug})::int`,
    })
    .from(challengeParticipantsTable)
    .innerJoin(
      challengesTable,
      eq(challengesTable.id, challengeParticipantsTable.challengeId),
    )
    .leftJoin(
      leetcodeProfilesTable,
      eq(
        leetcodeProfilesTable.username,
        challengeParticipantsTable.leetcodeUsername,
      ),
    )
    .leftJoin(
      solvedProblemsTable,
      and(
        eq(
          solvedProblemsTable.leetcodeUsername,
          challengeParticipantsTable.leetcodeUsername,
        ),
        gte(solvedProblemsTable.solvedAt, challengesTable.startsAt),
        lt(solvedProblemsTable.solvedAt, challengesTable.endsAt),
      ),
    )
    .where(inArray(challengeParticipantsTable.challengeId, challengeIds))
    .groupBy(
      challengeParticipantsTable.challengeId,
      challengeParticipantsTable.leetcodeUsername,
      leetcodeProfilesTable.displayName,
      leetcodeProfilesTable.avatarUrl,
    );

  const scores = new Map<number, Score[]>();
  for (const { challengeId, ...score } of rows) {
    scores.set(challengeId, [...(scores.get(challengeId) ?? []), score]);
  }
  return new Map([...scores].map(([id, list]) => [id, rankScores(list)]));
}

/**
 * Problems solved per participant and UTC day. Each problem counts once, on the
 * day it was first solved, so the days add up to the score.
 */
export async function getDailySolves(
  challenge: Challenge,
): Promise<{ date: string; leetcodeUsername: string; solved: number }[]> {
  const firstSolves = db
    .select({
      leetcodeUsername: solvedProblemsTable.leetcodeUsername,
      date: sql<string>`(min(${solvedProblemsTable.solvedAt}) at time zone 'UTC')::date::text`.as(
        "date",
      ),
    })
    .from(solvedProblemsTable)
    .innerJoin(
      challengeParticipantsTable,
      and(
        eq(challengeParticipantsTable.challengeId, challenge.id),
        eq(
          challengeParticipantsTable.leetcodeUsername,
          solvedProblemsTable.leetcodeUsername,
        ),
      ),
    )
    .where(
      and(
        gte(solvedProblemsTable.solvedAt, challenge.startsAt),
        lt(solvedProblemsTable.solvedAt, challenge.endsAt),
      ),
    )
    .groupBy(
      solvedProblemsTable.leetcodeUsername,
      solvedProblemsTable.problemSlug,
    )
    .as("first_solves");

  return db
    .select({
      date: firstSolves.date,
      leetcodeUsername: firstSolves.leetcodeUsername,
      solved: sql<number>`count(*)::int`,
    })
    .from(firstSolves)
    .groupBy(firstSolves.date, firstSolves.leetcodeUsername)
    .orderBy(firstSolves.date);
}

/** Notifies the app users among `usernames`, in the app and by push. */
export async function notifyParticipants(
  challenge: Pick<Challenge, "id" | "name">,
  usernames: string[],
  /** The LeetCode user the message is about */
  about: string | null,
  message: (username: string) => string,
): Promise<void> {
  if (!usernames.length) return;
  const users = await db
    .select({
      userId: userPreferencesTable.userId,
      username: userPreferencesTable.leetcodeUsername,
    })
    .from(userPreferencesTable)
    .where(
      and(
        eq(userPreferencesTable.isVerified, true),
        inArray(userPreferencesTable.leetcodeUsername, usernames),
      ),
    );
  if (!users.length) return;

  const recipients = users.map(({ userId, username }) => ({
    userId,
    message: message(username ?? ""),
  }));
  await db.insert(notificationsTable).values(
    recipients.map((r) => ({
      ...r,
      type: "challenge",
      leetcodeUsername: about,
    })),
  );
  await Promise.all(
    recipients.map((r) =>
      sendPushNotificationsForUser(r.userId, {
        title: `🏆 ${challenge.name}`,
        body: r.message,
        url: `/challenges/${challenge.id}`,
        icon: "/logo.svg",
        tag: `lc-challenge-${challenge.id}`,
      }),
    ),
  );
}

/**
 * Tells participants when the lead changes and when a challenge is over.
 *
 * @param polledSince When the poll cycle that just finished began. A result is
 *   final once a whole cycle has run after the end, so late solves are in.
 */
export async function announceChallenges(polledSince: Date): Promise<void> {
  const open = await db
    .select()
    .from(challengesTable)
    .where(
      and(
        isNull(challengesTable.finishedAt),
        lte(challengesTable.startsAt, polledSince),
      ),
    );
  const standingsById = await getStandings(open.map((c) => c.id));

  for (const challenge of open) {
    const standings = standingsById.get(challenge.id) ?? [];
    const usernames = standings.map((s) => s.leetcodeUsername);
    const finished = challenge.endsAt <= polledSince;
    const leader = findNewLeader(standings, challenge.leaderUsername);
    if (!finished && !leader) continue;

    try {
      // Save first: a failed push must not repeat the announcement every cycle.
      const [updated] = await db
        .update(challengesTable)
        .set({
          ...(leader && { leaderUsername: leader.leetcodeUsername }),
          ...(finished && { finishedAt: new Date() }),
        })
        .where(eq(challengesTable.id, challenge.id))
        .returning({ id: challengesTable.id });
      if (!updated) continue; // deleted meanwhile

      if (finished) {
        const result = describeResult(challenge.name, standings);
        const winner = leaders(standings)[0]?.leetcodeUsername ?? null;
        await notifyParticipants(challenge, usernames, winner, () => result);
      } else if (leader) {
        const name = leader.leetcodeUsername;
        await notifyParticipants(
          challenge,
          usernames,
          name,
          (username) =>
            `${username === name ? "You" : name} took the lead in "${challenge.name}" with ${problems(leader.solved)}`,
        );
      }
    } catch (err) {
      logger.error(
        { err, challengeId: challenge.id },
        "Failed to announce challenge update",
      );
    }
  }
}
