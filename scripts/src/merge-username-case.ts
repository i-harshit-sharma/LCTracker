import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({
  path: path.resolve(__dirname, "../../artifacts/api-server/.env"),
});

// Dynamic import so dotenv runs before lib/db reads DATABASE_URL
const { db, pool, sql } = await import("@workspace/db");

/**
 * One-off: lowercase every stored LeetCode username and merge rows that only
 * differed by case ("Alice" / "alice"). Safe to run again.
 *
 * Everything runs in one transaction. Without --apply it is rolled back, so the
 * dry run reports exactly what a real run would do.
 */
const steps = [
  {
    // Per person, the variant with the most real solves is the base. Rows from
    // the others are dropped if they are "Private" placeholders (each variant
    // guessed its own) or repeat a problem that a better variant has.
    label: "duplicate solves removed",
    query: sql`
      WITH variants AS (
        SELECT leetcode_username AS name,
               lower(leetcode_username) AS person,
               row_number() OVER (
                 PARTITION BY lower(leetcode_username)
                 ORDER BY count(*) FILTER (
                            WHERE submission_id NOT LIKE 'private-%'
                              AND submission_id NOT LIKE 'unknown-%') DESC,
                          count(*) DESC,
                          leetcode_username
               ) AS rank
        FROM solved_problems
        GROUP BY leetcode_username
      )
      DELETE FROM solved_problems s
      USING variants v
      WHERE v.name = s.leetcode_username
        AND v.rank > 1
        AND (
          s.submission_id LIKE 'private-%'
          OR s.submission_id LIKE 'unknown-%'
          OR EXISTS (
            SELECT 1
            FROM variants better
            JOIN solved_problems kept ON kept.leetcode_username = better.name
            WHERE better.person = v.person
              AND better.rank < v.rank
              AND kept.problem_slug = s.problem_slug
          )
        )`,
  },
  {
    label: "duplicate profiles removed (latest poll kept)",
    query: sql`
      DELETE FROM leetcode_profiles p
      USING (
        SELECT username,
               row_number() OVER (
                 PARTITION BY lower(username)
                 ORDER BY last_polled_at DESC NULLS LAST, username
               ) AS rank
        FROM leetcode_profiles
      ) r
      WHERE r.username = p.username AND r.rank > 1`,
  },
  {
    label: "duplicate follows removed (oldest kept)",
    query: sql`
      DELETE FROM follows f
      USING (
        SELECT id,
               row_number() OVER (
                 PARTITION BY user_id, lower(leetcode_username)
                 ORDER BY created_at, id
               ) AS rank
        FROM follows
      ) r
      WHERE r.id = f.id AND r.rank > 1`,
  },
  {
    label: "solves renamed",
    query: sql`
      UPDATE solved_problems SET leetcode_username = lower(leetcode_username)
      WHERE leetcode_username <> lower(leetcode_username)`,
  },
  {
    label: "profiles renamed",
    query: sql`
      UPDATE leetcode_profiles SET username = lower(username)
      WHERE username <> lower(username)`,
  },
  {
    label: "follows renamed",
    query: sql`
      UPDATE follows SET leetcode_username = lower(leetcode_username)
      WHERE leetcode_username <> lower(leetcode_username)`,
  },
  {
    label: "notifications renamed",
    query: sql`
      UPDATE notifications SET leetcode_username = lower(leetcode_username)
      WHERE leetcode_username <> lower(leetcode_username)`,
  },
  {
    label: "preferences renamed",
    query: sql`
      UPDATE user_preferences SET leetcode_username = lower(leetcode_username)
      WHERE leetcode_username <> lower(leetcode_username)`,
  },
];

class DryRunRollback extends Error {}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");

  try {
    await db.transaction(async (tx) => {
      // Hold off the poller and API writes until this commits or rolls back
      await tx.execute(sql`
        LOCK TABLE follows, leetcode_profiles, solved_problems, notifications,
          user_preferences IN SHARE ROW EXCLUSIVE MODE`);

      for (const { label, query } of steps) {
        const { rowCount } = await tx.execute(query);
        console.log(`${String(rowCount ?? 0).padStart(7)}  ${label}`);
      }
      if (!apply) throw new DryRunRollback();
    });
    console.log("\nDone. Changes saved.");
  } catch (err) {
    if (!(err instanceof DryRunRollback)) throw err;
    console.log("\nDry run: nothing was changed. Add --apply to save.");
  }
}

main()
  .catch((err) => {
    console.error("Failed, nothing was changed:", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
