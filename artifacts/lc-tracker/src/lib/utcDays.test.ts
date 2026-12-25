import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { format } from "date-fns";
import { lastYearOfDays } from "./utcDays";

const originalTz = process.env.TZ;

describe("lastYearOfDays", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalTz;
  });

  it.each([
    // Still 10 January in Los Angeles, already 11 January in Tokyo
    ["America/Los_Angeles", "2026-01-11T03:00:00Z", "2026-01-11"],
    ["Asia/Tokyo", "2026-01-10T18:00:00Z", "2026-01-10"],
  ])("should end on the UTC day in %s", (tz, now, expected) => {
    process.env.TZ = tz;
    vi.setSystemTime(new Date(now));
    const days = lastYearOfDays();
    expect(days).toHaveLength(365);
    expect(format(days[364], "yyyy-MM-dd")).toBe(expected);
  });
});
