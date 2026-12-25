import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("./challenges", () => ({
  announceChallenges: vi.fn(),
  getChallengeUsernames: vi.fn().mockResolvedValue([]),
}));

const state = vi.hoisted(() => ({
  follows: [] as string[],
  verified: [] as string[],
  profiles: {} as Record<string, any>,
  solves: [] as any[],
  scannerPosition: null as number | null,
  dbDown: false,
  failProfileWrite: false,
  followQueries: 0,
}));

vi.mock("./pushNotification", () => ({
  sendPushNotificationsForUser: vi.fn(),
}));
vi.mock("./posthog", () => ({ default: { capture: vi.fn() } }));

// Minimal in-memory DB. Conditions are reduced to the username they filter on.
vi.mock("@workspace/db", () => {
  const rowsOf = (table: string, condition: any) => {
    const [username] = [condition].flat();
    if (table === "profiles") return [state.profiles[username] ?? []].flat();
    if (table === "solves")
      return state.solves.filter((s) => s.leetcodeUsername === username);
    if (table === "scanner" && state.scannerPosition)
      return [{ value: String(state.scannerPosition) }];
    if (table === "preferences")
      return state.verified.map((leetcodeUsername) => ({
        userId: `owner-of-${leetcodeUsername}`,
        leetcodeUsername,
      }));
    return [];
  };
  const db: any = {
    selectDistinct: () => ({
      from: async () => {
        state.followQueries++;
        if (state.dbDown) throw new Error("ECONNREFUSED");
        return state.follows.map((leetcodeUsername) => ({ leetcodeUsername }));
      },
    }),
    select: () => ({
      from: (table: string) => ({
        where: (condition: any) =>
          Object.assign(Promise.resolve(rowsOf(table, condition)), {
            limit: async (n: number) => rowsOf(table, condition).slice(0, n),
          }),
      }),
    }),
    // Only used to fill in one stored solve, by id
    update: () => ({
      set: (values: any) => ({
        where: async (id: unknown) => {
          Object.assign(
            state.solves.find((s) => s.id === id),
            values,
          );
        },
      }),
    }),
    insert: (table: string) => ({
      values: (values: any) => ({
        onConflictDoUpdate: async () => {
          if (state.failProfileWrite) throw new Error("write failed");
          if (table === "profiles") state.profiles[values.username] = values;
        },
        onConflictDoNothing: async () => {
          if (table === "solves")
            for (const v of values)
              state.solves.push({
                id: state.solves.length + 1,
                createdAt: new Date(),
                ...v,
              });
        },
      }),
    }),
    transaction: async (run: any) => {
      const before = {
        profiles: { ...state.profiles },
        solves: [...state.solves],
      };
      try {
        return await run(db);
      } catch (err) {
        Object.assign(state, before);
        throw err;
      }
    },
  };
  return {
    db,
    followsTable: "follows",
    leetcodeProfilesTable: "profiles",
    solvedProblemsTable: "solves",
    notificationsTable: "notifications",
    scannerMetadataTable: "scanner",
    userPreferencesTable: "preferences",
    eq: (_column: unknown, value: unknown) => value,
    inArray: vi.fn(),
    and: (...conditions: unknown[]) => conditions,
  };
});

vi.mock("./leetcode", () => ({
  LeetCodeAuthError: class extends Error {},
  getRecentAcceptedSubmissions: vi.fn(),
  getLeetCodeProfile: vi.fn(),
  getLeetCodeFollowing: vi.fn().mockResolvedValue([]),
  getProblemDifficulty: vi.fn(),
  getLatestSubmissionId: vi.fn().mockResolvedValue(null),
  getSubmissionDetails: vi.fn(),
  sleep: vi.fn(),
  INTER_USER_DELAY_MS: 0,
}));

import {
  backfillUserProblems,
  runPollCycle,
  startPoller,
  stopPoller,
} from "./poller";
import * as leetcode from "./leetcode";
import { announceChallenges, getChallengeUsernames } from "./challenges";

// Old enough that no notification is sent
const twoSum = {
  id: "1",
  title: "Two Sum",
  titleSlug: "two-sum",
  timestamp: "1700000000",
};
const oldSolve = {
  leetcodeUsername: "alice",
  problemSlug: "old-solve",
  submissionId: "0",
  difficulty: "Easy",
};
const storedSlugs = (username = "alice") =>
  state.solves
    .filter((s) => s.leetcodeUsername === username && s !== oldSolve)
    .map((s) => s.problemSlug);

beforeEach(() => {
  Object.assign(state, {
    follows: ["alice"],
    verified: [],
    profiles: {
      alice: { totalSolved: 1, easySolved: 1, mediumSolved: 0, hardSolved: 0 },
    },
    solves: [oldSolve],
    dbDown: false,
    failProfileWrite: false,
    followQueries: 0,
    scannerPosition: null,
  });
  vi.mocked(leetcode.getLeetCodeProfile).mockResolvedValue({
    username: "alice",
    realName: null,
    userAvatar: null,
    totalSolved: 2,
    easySolved: 2,
    mediumSolved: 0,
    hardSolved: 0,
    aboutMe: null,
    isPrivate: false,
  });
  vi.mocked(leetcode.getRecentAcceptedSubmissions).mockResolvedValue([twoSum]);
  vi.mocked(leetcode.getProblemDifficulty).mockResolvedValue("Easy");
});

describe("new solve detection", () => {
  it("should pick up a solve on the next cycle after a failed fetch", async () => {
    vi.mocked(leetcode.getRecentAcceptedSubmissions).mockResolvedValueOnce(
      null,
    );

    await runPollCycle();
    expect(storedSlugs()).toEqual([]);
    expect(state.profiles.alice.easySolved).toBe(1);

    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum"]);
    expect(state.profiles.alice.easySolved).toBe(2);
  });

  it("should not count a solve twice after a failed profile fetch", async () => {
    vi.mocked(leetcode.getLeetCodeProfile).mockResolvedValueOnce(null);
    await runPollCycle();
    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum"]);
  });

  it("should keep a solve whose difficulty lookup failed", async () => {
    vi.mocked(leetcode.getProblemDifficulty).mockResolvedValue("Unknown");
    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum"]);
  });

  it("should retry the same solve if saving fails", async () => {
    state.failProfileWrite = true;
    await runPollCycle();
    expect(storedSlugs()).toEqual([]);

    state.failProfileWrite = false;
    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum"]);
  });

  it("should still record a hidden solve as private", async () => {
    vi.mocked(leetcode.getRecentAcceptedSubmissions).mockResolvedValue([]);
    await runPollCycle();
    expect(storedSlugs()).toEqual([expect.stringMatching(/^private-easy-/)]);
  });

  it("should not invent history when a backfill fetch fails", async () => {
    vi.mocked(leetcode.getRecentAcceptedSubmissions).mockResolvedValue(null);
    await expect(backfillUserProblems("alice")).rejects.toThrow();
    expect(storedSlugs()).toEqual([]);
  });

  it("should not report backfilled solves again on the next cycle", async () => {
    await backfillUserProblems("alice");
    expect(state.profiles.alice.easySolved).toBe(2);
    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum"]);
  });
});

describe("tracked users", () => {
  it("should poll a challenge participant nobody follows, then announce", async () => {
    Object.assign(state, { follows: [] });
    vi.mocked(getChallengeUsernames).mockResolvedValueOnce(["alice"]);
    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum"]);
    expect(announceChallenges).toHaveBeenCalled();
  });

  it("should load history, then new solves, of a verified user nobody follows", async () => {
    Object.assign(state, { follows: [], verified: ["alice"] });
    Object.assign(state, { solves: [], profiles: {} });
    await runPollCycle();
    // Two solved, one visible: the other is a dated-1970 placeholder
    expect(storedSlugs()).toEqual(["two-sum", "private-easy-0-0"]);

    const profile = (await leetcode.getLeetCodeProfile("alice"))!;
    vi.mocked(leetcode.getLeetCodeProfile).mockResolvedValue({
      ...profile,
      totalSolved: 3,
      easySolved: 3,
    });
    vi.mocked(leetcode.getRecentAcceptedSubmissions).mockResolvedValue([
      { ...twoSum, id: "2", titleSlug: "three-sum" },
      twoSum,
    ]);
    await runPollCycle();
    expect(storedSlugs()).toEqual(["two-sum", "private-easy-0-0", "three-sum"]);
  });

  it("should treat the first solve of a user with none as new", async () => {
    Object.assign(state, {
      profiles: {
        alice: {
          totalSolved: 0,
          easySolved: 0,
          mediumSolved: 0,
          hardSolved: 0,
        },
      },
      solves: [],
    });
    vi.mocked(leetcode.getLeetCodeFollowing).mockClear();
    await runPollCycle();
    // Only a normal poll, not a backfill, fetches who they follow
    expect(leetcode.getLeetCodeFollowing).toHaveBeenCalledOnce();
    expect(storedSlugs()).toContain("two-sum");
  });

  it("should poll each person once, whatever the case", async () => {
    Object.assign(state, { follows: ["Alice", "alice"], verified: ["ALICE"] });
    vi.mocked(leetcode.getLeetCodeProfile).mockClear();
    await runPollCycle();
    expect(vi.mocked(leetcode.getLeetCodeProfile).mock.calls).toEqual([
      ["alice"],
    ]);
  });
});

describe("global scanner", () => {
  // The scanner's position is the only row it reads from its own table
  const scanFinds = async (timestamp: number) => {
    vi.stubEnv("LEETCODE_SESSION", "session");
    vi.stubEnv("LEETCODE_CSRF_TOKEN", "token");
    state.scannerPosition = 99;
    vi.mocked(leetcode.getLatestSubmissionId).mockResolvedValueOnce(100);
    vi.mocked(leetcode.getSubmissionDetails).mockResolvedValueOnce({
      timestamp,
      statusCode: 10,
      user: { username: "Alice" },
      question: { titleSlug: "hidden-one", title: "Hidden One" },
    });
    await runPollCycle();
  };

  beforeEach(() => {
    vi.mocked(leetcode.getRecentAcceptedSubmissions).mockResolvedValue([]);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("should fill in the placeholder a poll already stored", async () => {
    // The poll in this cycle counts the solve as private, then the scan finds it
    await scanFinds(1_700_000_000);
    expect(storedSlugs()).toEqual(["hidden-one"]);
    expect(state.solves.at(-1)).toMatchObject({
      submissionId: "100",
      solvedAt: new Date(1_700_000_000_000),
    });
  });

  it("should count a solve that no poll has seen only once", async () => {
    const before = (await leetcode.getLeetCodeProfile("alice"))!;
    // LeetCode's count goes up between the poll and the scan
    vi.mocked(leetcode.getLeetCodeProfile).mockResolvedValueOnce({
      ...before,
      totalSolved: 1,
      easySolved: 1,
    });
    await scanFinds(1_700_000_000);
    expect(storedSlugs()).toEqual(["hidden-one"]);
    expect(state.profiles.alice.easySolved).toBe(2);

    await runPollCycle();
    expect(storedSlugs()).toEqual(["hidden-one"]);
  });
});

describe("polling loop", () => {
  afterEach(() => {
    stopPoller();
    vi.useRealTimers();
  });

  it("should keep polling after a cycle fails", async () => {
    vi.useFakeTimers();
    state.dbDown = true;
    startPoller();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.followQueries).toBe(1);

    state.dbDown = false;
    await vi.advanceTimersByTimeAsync(15 * 60 * 1_000);
    expect(state.followQueries).toBeGreaterThan(1);
  });
});
