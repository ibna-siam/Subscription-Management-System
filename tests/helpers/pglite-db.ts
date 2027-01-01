import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import {
  __setDatabaseOverrideForTests,
  type PoolDatabase,
} from "@/db/client";
import * as schema from "@/db/schema";

/**
 * Boots an isolated, real in-memory PostgreSQL engine (PGlite) and applies
 * the actual generated Drizzle SQL migration files from `./drizzle/*.sql`.
 * This tests real Postgres foreign keys, CHECK constraints, UNIQUE indexes,
 * numeric(18, 8) precision, jsonb columns, and ACID transactions without
 * touching any external or live Neon database.
 */
export async function createIsolatedTestDatabase() {
  const client = new PGlite();
  const migrationDir = path.resolve(process.cwd(), "drizzle");
  const sqlFiles = fs
    .readdirSync(migrationDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (sqlFiles.length === 0) {
    throw new Error(
      "No generated SQL migrations found in ./drizzle. Run `npm.cmd run db:generate` first.",
    );
  }

  for (const file of sqlFiles) {
    const rawSql = fs.readFileSync(path.join(migrationDir, file), "utf8");
    const statements = rawSql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const stmt of statements) {
      await client.exec(stmt);
    }
  }

  const db = drizzle(client, { schema });
  __setDatabaseOverrideForTests(db as unknown as PoolDatabase);

  return {
    client,
    db: db as unknown as PoolDatabase,
    async cleanup() {
      __setDatabaseOverrideForTests(null);
      await client.close();
    },
  };
}
