import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Without a listener, an idle connection dropping (e.g. a DB restart) is an
// unhandled "error" event and kills the process. The pool replaces the client.
pool.on("error", (err) => {
  console.error("Idle Postgres client error:", err.message);
});

export const db = drizzle(pool, { schema });

export * from "./schema";
export {
  sql,
  eq,
  desc,
  gte,
  lt,
  and,
  or,
  inArray,
  isNull,
  lte,
} from "drizzle-orm";
