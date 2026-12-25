import { describe, it, expect, afterEach } from "vitest";
import { formatUtcHourLocal, suggestReminderHour } from "./reminderTime";

const originalTz = process.env.TZ;

describe("streak reminder time", () => {
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("should suggest the evening in India, shown in local time", () => {
    process.env.TZ = "Asia/Kolkata";
    expect(suggestReminderHour()).toBe(14);
    expect(formatUtcHourLocal(14)).toMatch(/7:30\sPM|19:30/);
  });

  it("should suggest the end of the UTC day in the Americas", () => {
    process.env.TZ = "America/Los_Angeles";
    expect(suggestReminderHour()).toBe(22);
  });
});
