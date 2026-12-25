import { describe, it, expect, vi } from "vitest";
vi.mock("@workspace/db", () => ({}));
vi.mock("./pushNotification", () => ({}));
import { describeResult, findNewLeader, rankScores } from "./challenges";

const standings = (scores: Record<string, number>) =>
  rankScores(
    Object.entries(scores).map(([leetcodeUsername, solved]) => ({
      leetcodeUsername,
      displayName: null,
      avatarUrl: null,
      solved,
    })),
  );

describe("rankScores", () => {
  it("should share a rank between equal scores", () => {
    const ranked = standings({ carol: 1, bob: 5, alice: 5 });
    expect(ranked.map((s) => [s.rank, s.leetcodeUsername])).toEqual([
      [1, "alice"],
      [1, "bob"],
      [3, "carol"],
    ]);
  });
});

describe("findNewLeader", () => {
  it("should report someone who moves ahead alone", () => {
    const now = standings({ alice: 2, bob: 3 });
    expect(findNewLeader(now, "alice")?.leetcodeUsername).toBe("bob");
  });

  it.each([
    ["the leader is the same", { alice: 3, bob: 2 }],
    ["someone only draws level", { alice: 3, bob: 3 }],
    ["nobody has solved anything", { alice: 0, bob: 0 }],
  ])("should report nobody when %s", (_case, scores) => {
    expect(findNewLeader(standings(scores), "alice")).toBeNull();
  });
});

describe("describeResult", () => {
  it.each([
    [{ alice: 1, bob: 0 }, 'alice won "Race" with 1 problem'],
    [
      { alice: 4, bob: 4, carol: 4, dave: 1 },
      'alice, bob and carol tied for first in "Race" with 4 problems',
    ],
    [{ alice: 0, bob: 0 }, '"Race" ended without any solves'],
  ])("should describe %o", (scores, expected) => {
    expect(describeResult("Race", standings(scores))).toBe(expected);
  });
});
