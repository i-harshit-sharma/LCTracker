import { describe, it, expect, vi } from "vitest";
vi.mock("@workspace/db", () => ({}));
import { computeStreak, utcDay } from "./streak";

const TODAY = 1000;

describe("computeStreak", () => {
  it("should count days in a row up to today", () => {
    expect(computeStreak([997, 998, 999, 1000], TODAY)).toEqual({
      current: 4,
      longest: 4,
      solvedToday: true,
    });
  });

  it("should keep yesterday's streak alive", () => {
    expect(computeStreak([998, 999], TODAY)).toEqual({
      current: 2,
      longest: 2,
      solvedToday: false,
    });
  });

  it("should end after a full day without a solve", () => {
    expect(computeStreak([997, 998], TODAY).current).toBe(0);
  });

  it("should restart after a gap and remember the longest", () => {
    expect(computeStreak([990, 991, 992, 999, 1000], TODAY)).toEqual({
      current: 2,
      longest: 3,
      solvedToday: true,
    });
  });

  it("should be empty without solves", () => {
    expect(computeStreak([], TODAY)).toEqual({
      current: 0,
      longest: 0,
      solvedToday: false,
    });
  });

  it("should start days at midnight UTC", () => {
    expect(utcDay(new Date("2026-01-02T00:00:00Z"))).toBe(
      utcDay(new Date("2026-01-01T23:59:59Z")) + 1,
    );
  });
});
