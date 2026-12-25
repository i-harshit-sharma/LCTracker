import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ users: [] as any[], solves: [] as any[] }));

vi.mock("@workspace/db", () => ({
  db: {
    select: () => ({
      from: (table: string) => ({
        where: () =>
          table === "preferences"
            ? Promise.resolve(state.users)
            : { groupBy: () => ({ orderBy: async () => state.solves }) },
      }),
    }),
  },
  userPreferencesTable: "preferences",
  solvedProblemsTable: "solves",
  and: vi.fn(),
  eq: vi.fn(),
  gte: vi.fn(),
  inArray: vi.fn(),
  sql: vi.fn(),
}));
vi.mock("./leetcode", () => ({
  getRecentAcceptedSubmissions: vi.fn(),
  sleep: vi.fn(),
  INTER_USER_DELAY_MS: 0,
}));
vi.mock("./pushNotification", () => ({
  sendPushNotificationsForUser: vi.fn(),
}));

import { getRecentAcceptedSubmissions } from "./leetcode";
import { sendPushNotificationsForUser } from "./pushNotification";
import { utcDay } from "./streak";
import { sendStreakReminders } from "./streakReminder";

const now = new Date("2026-01-10T20:00:00Z");
const today = utcDay(now);
const solvedOn = (...days: number[]) =>
  days.map((day) => ({ username: "alice", day }));
const lastSubmission = (time: string) =>
  vi.mocked(getRecentAcceptedSubmissions).mockResolvedValue([
    {
      id: "1",
      title: "Two Sum",
      titleSlug: "two-sum",
      timestamp: String(Date.parse(time) / 1_000),
    },
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  state.users = [{ userId: "user-1", username: "alice" }];
  state.solves = solvedOn(today - 2, today - 1);
  lastSubmission("2026-01-09T10:00:00Z");
});

describe("sendStreakReminders", () => {
  it("should remind someone whose streak is about to end", async () => {
    await sendStreakReminders(now);
    expect(sendPushNotificationsForUser).toHaveBeenCalledExactlyOnceWith(
      "user-1",
      expect.objectContaining({
        title: "🔥 Keep your 2-day streak",
        body: "Solve a problem in the next 4 hours to keep it going.",
      }),
      4 * 60 * 60,
    );
  });

  it("should not remind someone who solved today", async () => {
    state.solves = solvedOn(today - 1, today);
    await sendStreakReminders(now);
    expect(sendPushNotificationsForUser).not.toHaveBeenCalled();
  });

  it("should notice a solve the poller has not stored yet", async () => {
    lastSubmission("2026-01-10T19:55:00Z");
    await sendStreakReminders(now);
    expect(sendPushNotificationsForUser).not.toHaveBeenCalled();
  });

  it("should not remind someone without a streak", async () => {
    state.solves = solvedOn(today - 5);
    await sendStreakReminders(now);
    expect(sendPushNotificationsForUser).not.toHaveBeenCalled();
  });

  it("should still remind the others if one push fails", async () => {
    state.users.push({ userId: "user-2", username: "alice" });
    vi.mocked(sendPushNotificationsForUser).mockRejectedValueOnce(
      new Error("push failed"),
    );
    await sendStreakReminders(now);
    expect(sendPushNotificationsForUser).toHaveBeenCalledTimes(2);
  });
});
