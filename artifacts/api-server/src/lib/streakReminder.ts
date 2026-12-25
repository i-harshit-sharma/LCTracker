/**
 * streakReminder.ts — Daily "keep your streak" push
 *
 * Sent at the UTC hour a user picked, if they have a streak and have not solved
 * anything yet today. Verified users only, since their solves are tracked.
 */

import { db, userPreferencesTable, and, eq } from "@workspace/db";

import {
  getRecentAcceptedSubmissions,
  sleep,
  INTER_USER_DELAY_MS,
} from "./leetcode";
import { logger } from "./logger";
import { sendPushNotificationsForUser } from "./pushNotification";
import { DAY_MS, getStreaks, utcDay } from "./streak";

export async function sendStreakReminders(now: Date): Promise<void> {
  const users = await db
    .select({
      userId: userPreferencesTable.userId,
      username: userPreferencesTable.leetcodeUsername,
    })
    .from(userPreferencesTable)
    .where(
      and(
        eq(userPreferencesTable.streakReminderHour, now.getUTCHours()),
        eq(userPreferencesTable.isVerified, true),
      ),
    );
  if (!users.length) return;

  const streaks = await getStreaks(
    users.flatMap((u) => u.username ?? []),
    now,
  );
  const today = utcDay(now);
  const msLeft = (today + 1) * DAY_MS - now.getTime();
  const hoursLeft = Math.max(1, Math.round(msLeft / (60 * 60 * 1_000)));

  for (const { userId, username } of users) {
    const streak = username ? streaks.get(username) : undefined;
    if (!username || !streak?.current || streak.solvedToday) continue;

    try {
      // They may have solved something since the last poll
      const recent = await getRecentAcceptedSubmissions(username, 1);
      const solvedToday = recent?.some(
        (s) => utcDay(new Date(Number(s.timestamp) * 1_000)) >= today,
      );
      if (!solvedToday) {
        await sendPushNotificationsForUser(
          userId,
          {
            title: `🔥 Keep your ${streak.current}-day streak`,
            body: `Solve a problem in the next ${hoursLeft} hour${hoursLeft === 1 ? "" : "s"} to keep it going.`,
            url: "https://leetcode.com/problemset/",
            icon: "/logo.svg",
            tag: "lc-streak-reminder",
          },
          Math.floor(msLeft / 1_000), // useless once the day is over
        );
      }
    } catch (err) {
      logger.error({ err, userId }, "Failed to send streak reminder");
    }
    await sleep(INTER_USER_DELAY_MS);
  }
}
