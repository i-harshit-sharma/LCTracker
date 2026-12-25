/**
 * streak.ts — Solve streaks, computed from solved_problems
 *
 * A streak is a run of consecutive UTC days (the days LeetCode itself uses) with
 * at least one solve. It stays alive until the day after its last solve is over.
 */

import { db, solvedProblemsTable, and, gte, inArray, sql } from "@workspace/db";

export const DAY_MS = 24 * 60 * 60 * 1_000;

export interface Streak {
  current: number;
  longest: number;
  solvedToday: boolean;
}

export const NO_STREAK: Streak = { current: 0, longest: 0, solvedToday: false };

/** Days since 1970-01-01 in UTC. */
export function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

/** `days` are the days with a solve, unique and in ascending order. */
export function computeStreak(days: number[], today: number): Streak {
  let run = 0;
  let longest = 0;
  let previous: number | null = null;
  for (const day of days) {
    run = previous !== null && day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  if (previous === null) return NO_STREAK;
  return {
    current: previous >= today - 1 ? run : 0,
    longest,
    solvedToday: previous >= today,
  };
}

/** Streaks by username. Users without dated solves are left out. */
export async function getStreaks(
  usernames: string[],
  now: Date = new Date(),
): Promise<Map<string, Streak>> {
  if (!usernames.length) return new Map();

  const day = sql<number>`floor(extract(epoch from ${solvedProblemsTable.solvedAt}) / 86400)::int`;
  const rows = await db
    .select({ username: solvedProblemsTable.leetcodeUsername, day })
    .from(solvedProblemsTable)
    .where(
      and(
        inArray(solvedProblemsTable.leetcodeUsername, usernames),
        // Backfilled solves without a known date are stored as 1970-01-01
        gte(solvedProblemsTable.solvedAt, new Date(DAY_MS)),
      ),
    )
    .groupBy(solvedProblemsTable.leetcodeUsername, day)
    .orderBy(day);

  const daysByUser = new Map<string, number[]>();
  for (const row of rows) {
    const days = daysByUser.get(row.username) ?? [];
    days.push(row.day);
    daysByUser.set(row.username, days);
  }

  const today = utcDay(now);
  return new Map(
    [...daysByUser].map(([username, days]) => [
      username,
      computeStreak(days, today),
    ]),
  );
}

export async function getStreak(username: string): Promise<Streak> {
  return (await getStreaks([username])).get(username) ?? NO_STREAK;
}
