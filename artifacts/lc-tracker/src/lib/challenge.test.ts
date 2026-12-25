import { describe, it, expect, vi, afterEach } from "vitest";
import type { ChallengeDetail } from "@workspace/api-client-react";
import { participantColors, runningTotals } from "./challenge";

const standing = (leetcodeUsername: string, solved: number, rank: number) => ({
  leetcodeUsername,
  displayName: null,
  avatarUrl: null,
  solved,
  rank,
});
const challenge: ChallengeDetail = {
  id: 1,
  name: "Race",
  goal: null,
  startDate: "2026-01-10",
  endDate: "2026-01-20",
  status: "active",
  isCreator: true,
  standings: [standing("bob", 3, 1), standing("alice", 1, 2)],
  dailySolves: [
    { date: "2026-01-10", leetcodeUsername: "bob", solved: 1 },
    { date: "2026-01-12", leetcodeUsername: "alice", solved: 1 },
    { date: "2026-01-12", leetcodeUsername: "bob", solved: 2 },
  ],
};

describe("challenge progress", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("should add up days until today, including days without solves", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-12T12:00:00Z"));
    expect(runningTotals(challenge)).toEqual([
      { day: "Jan 9", alice: 0, bob: 0 },
      { day: "Jan 10", alice: 0, bob: 1 },
      { day: "Jan 11", alice: 0, bob: 1 },
      { day: "Jan 12", alice: 1, bob: 3 },
    ]);
  });

  it("should stop at the end date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    expect(runningTotals(challenge).at(-1)).toMatchObject({ day: "Jan 20" });
  });

  it("should keep a participant's color when the ranking changes", () => {
    const reversed = [...challenge.standings].reverse();
    expect(participantColors({ ...challenge, standings: reversed })).toEqual(
      participantColors(challenge),
    );
  });
});
