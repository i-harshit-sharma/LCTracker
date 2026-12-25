import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getRecentAcceptedSubmissions,
  getLeetCodeProfile,
  getSubmissionDetails,
  LeetCodeAuthError,
} from "./leetcode";

// Mock global fetch
global.fetch = vi.fn();

describe("leetcode api client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getRecentAcceptedSubmissions", () => {
    it("should return a list of submissions on success", async () => {
      const mockSubmissions = [
        {
          id: "1",
          title: "Two Sum",
          titleSlug: "two-sum",
          timestamp: "1610000000",
        },
      ];

      (fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            recentAcSubmissionList: mockSubmissions,
          },
        }),
      });

      const result = await getRecentAcceptedSubmissions("testuser");
      expect(result).toEqual(mockSubmissions);
      expect(fetch).toHaveBeenCalledWith(
        "https://leetcode.com/graphql",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining("recentAcSubmissions"),
        }),
      );
    });

    it("should return null on failure, not an empty list", async () => {
      vi.useFakeTimers();
      (fetch as any).mockResolvedValue({
        ok: false,
        status: 500,
      });

      const promise = getRecentAcceptedSubmissions("testuser");
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toBeNull();
      vi.useRealTimers();
    });
  });

  describe("getSubmissionDetails", () => {
    const respondWithError = (message: string) =>
      (fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ errors: [{ message }] }),
      });

    it("should throw on an expired session without retrying", async () => {
      respondWithError("User is not authenticated");

      await expect(getSubmissionDetails(1)).rejects.toBeInstanceOf(
        LeetCodeAuthError,
      );
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("should return null when only this submission is off limits", async () => {
      respondWithError("You do not have permission");

      await expect(getSubmissionDetails(1)).resolves.toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe("getLeetCodeProfile", () => {
    it("should return profile data on success", async () => {
      const mockProfile = {
        matchedUser: {
          username: "testuser",
          profile: {
            realName: "Test User",
            userAvatar: "https://avatar.com",
            aboutMe: "I love code",
          },
          submitStats: {
            acSubmissionNum: [
              { difficulty: "All", count: 100 },
              { difficulty: "Easy", count: 50 },
              { difficulty: "Medium", count: 30 },
              { difficulty: "Hard", count: 20 },
            ],
          },
        },
      };

      (fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: mockProfile,
        }),
      });

      const result = await getLeetCodeProfile("testuser");
      expect(result).toEqual({
        username: "testuser",
        realName: "Test User",
        userAvatar: "https://avatar.com",
        totalSolved: 100,
        easySolved: 50,
        mediumSolved: 30,
        hardSolved: 20,
        aboutMe: "I love code",
        isPrivate: false,
      });
    });

    it("should return null if user not found", async () => {
      (fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            matchedUser: null,
          },
        }),
      });

      const result = await getLeetCodeProfile("nonexistent");
      expect(result).toBeNull();
    });
  });
});
