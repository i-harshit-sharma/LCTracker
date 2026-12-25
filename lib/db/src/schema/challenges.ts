import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  primaryKey,
} from "drizzle-orm/pg-core";

/**
 * challenges — a contest between LeetCode users: most problems solved between
 * two UTC dates wins.
 */
export const challengesTable = pgTable("challenges", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** Clerk user ID of the person who created it */
  creatorUserId: text("creator_user_id").notNull(),
  /** Optional number of problems each participant aims for */
  goal: integer("goal"),
  /** Start of the first day, UTC */
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  /** End of the last day, UTC (exclusive) */
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  /** The last leader that participants were told about */
  leaderUsername: text("leader_username"),
  /** When the result was announced. Null until then. */
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** challenge_participants — the LeetCode users in each challenge. */
export const challengeParticipantsTable = pgTable(
  "challenge_participants",
  {
    challengeId: integer("challenge_id")
      .notNull()
      .references(() => challengesTable.id, { onDelete: "cascade" }),
    /** Lowercase LeetCode username */
    leetcodeUsername: text("leetcode_username").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.challengeId, table.leetcodeUsername] }),
  ],
);

export type Challenge = typeof challengesTable.$inferSelect;
