import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";

vi.mock("./posthog", () => ({ default: { capture: vi.fn() } }));
vi.mock("./auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.userId = req.headers["x-test-user"];
    next();
  },
}));
vi.mock("./leetcode", () => ({
  getLeetCodeProfile: vi.fn().mockResolvedValue(null),
  getLeetCodeFollowing: vi.fn().mockResolvedValue([]),
}));
vi.mock("./poller", () => ({ isTracked: vi.fn().mockResolvedValue(false) }));
vi.mock("./streak", () => ({
  getStreak: async () => ({ current: 0, longest: 0, solvedToday: false }),
}));
// Only "cached" has a stored profile
vi.mock("@workspace/db", () => {
  const rows = (table: string, username: string) =>
    table === "profiles" && username === "cached" ? [{ username }] : [];
  return {
    db: {
      select: () => ({
        from: (table: string) => ({
          where: (username: string) => ({
            limit: async () => rows(table, username),
            orderBy: () => ({ limit: async () => [] }),
          }),
        }),
      }),
    },
    leetcodeProfilesTable: "profiles",
    solvedProblemsTable: "solves",
    eq: (_column: unknown, value: string) => value,
    desc: vi.fn(),
  };
});

import profilesRouter from "../routes/profiles";
import { getLeetCodeProfile } from "./leetcode";

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express().use(profilesRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});

const request = (user: string, path: string, method = "GET") =>
  fetch(base + path, { method, headers: { "x-test-user": user } });

describe("LeetCode rate limit", () => {
  it("should stop a user after 30 live lookups, across routes", async () => {
    for (let i = 0; i < 30; i++) {
      const res = await request("alice", `/profiles/unknown-${i}`);
      expect(res.status).toBe(404);
    }

    const blocked = await request("alice", "/profiles/another");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(await blocked.json()).toEqual({
      error: expect.stringContaining("Too many requests"),
    });
    expect((await request("alice", "/profiles/x/save", "POST")).status).toBe(
      429,
    );
    expect(getLeetCodeProfile).toHaveBeenCalledTimes(30);

    // Stored profiles still load, and other users are unaffected
    expect((await request("alice", "/profiles/cached")).status).toBe(200);
    expect((await request("bob", "/profiles/another")).status).toBe(404);
  });

  it("should not count stored profiles", async () => {
    for (let i = 0; i < 35; i++) {
      expect((await request("carol", "/profiles/cached")).status).toBe(200);
    }
    expect((await request("carol", "/profiles/unknown")).status).toBe(404);
  });
});
