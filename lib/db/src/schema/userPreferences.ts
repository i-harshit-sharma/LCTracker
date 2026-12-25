import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

/**
 * user_preferences — per-user digest email settings.
 * Keyed by Clerk userId. Created on first GET /api/preferences with defaults.
 */
export const userPreferencesTable = pgTable("user_preferences", {
  /** Clerk user ID — primary key (one row per user) */
  userId: text("user_id").primaryKey(),

  /**
   * UTC hour (0-23) at which the daily digest should be sent.
   * Defaults to 20 (8 PM UTC).
   */
  digestHour: integer("digest_hour").notNull().default(20),

  /**
   * UTC minute (0-59) at which the daily digest should be sent.
   * Defaults to 0, UI exposes 5-minute steps.
   */
  digestMinute: integer("digest_minute").notNull().default(0),

  /** Whether digest emails are enabled for this user. */
  emailEnabled: boolean("email_enabled").notNull().default(true),

  /** The user's own LeetCode username for personal stats. */
  leetcodeUsername: text("leetcode_username"),

  /** Whether the user has verified ownership of their LeetCode account. */
  isVerified: boolean("is_verified").notNull().default(false),

  /** Unique token user must add to their LeetCode bio for verification. */
  verificationToken: text("verification_token"),

  /** Whether the user has completed the onboarding product tour. */
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),

  /** UTC hour (0-23) of the daily streak reminder push. Null means off. */
  streakReminderHour: integer("streak_reminder_hour"),

  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertUserPreferencesSchema = createInsertSchema(
  userPreferencesTable,
).omit({
  updatedAt: true,
});
export const selectUserPreferencesSchema =
  createSelectSchema(userPreferencesTable);

export type UserPreferences = typeof userPreferencesTable.$inferSelect;
export type InsertUserPreferences = z.infer<typeof insertUserPreferencesSchema>;
