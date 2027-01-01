import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { drizzle as drizzleHttp, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import {
  drizzle as drizzlePool,
  type NeonDatabase,
} from "drizzle-orm/neon-serverless";
import ws from "ws";
import { getServerEnv } from "@/lib/env";
import * as schema from "./schema";

if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export type AppDatabase = NeonHttpDatabase<typeof schema> | NeonDatabase<typeof schema>;
export type PoolDatabase = NeonDatabase<typeof schema>;
export type DbExecutor = Parameters<Parameters<PoolDatabase["transaction"]>[0]>[0] | AppDatabase;

interface GlobalDbCache {
  __smsHttpDb?: NeonHttpDatabase<typeof schema>;
  __smsNeonPool?: Pool;
  __smsPoolDb?: PoolDatabase;
}

const globalCache = globalThis as unknown as GlobalDbCache;

let testDbOverride: PoolDatabase | null = null;

export function __setDatabaseOverrideForTests(
  override: PoolDatabase | null,
): void {
  testDbOverride = override;
}

/**
 * Stateless Neon HTTP Drizzle client (`drizzle-orm/neon-http`).
 * Default choice for Server Components, read queries, and single-statement writes.
 */
export function getDb(): AppDatabase {
  if (testDbOverride) {
    return testDbOverride;
  }

  if (!globalCache.__smsHttpDb) {
    const env = getServerEnv();
    const sqlClient = neon(env.DATABASE_URL);
    globalCache.__smsHttpDb = drizzleHttp({ client: sqlClient, schema });
  }

  return globalCache.__smsHttpDb;
}

/**
 * Pooled WebSocket Neon Drizzle client (`drizzle-orm/neon-serverless`).
 * Used exclusively where interactive multi-statement ACID transactions are required.
 */
export function getPoolDb(): PoolDatabase {
  if (testDbOverride) {
    return testDbOverride;
  }

  if (!globalCache.__smsPoolDb) {
    const env = getServerEnv();
    const pool =
      globalCache.__smsNeonPool ??
      new Pool({
        connectionString: env.DATABASE_URL,
        max: 10,
      });
    globalCache.__smsNeonPool = pool;
    globalCache.__smsPoolDb = drizzlePool({ client: pool, schema });
  }

  return globalCache.__smsPoolDb;
}

export type SystemJobScope =
  | "expiry_monitor"
  | "notification_dispatcher"
  | "webhook_delivery"
  | "auth_audit";

/**
 * Executes a multi-step unit of work inside a single PostgreSQL ACID transaction.
 */
export async function withTransaction<T>(
  work: (tx: Parameters<Parameters<PoolDatabase["transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  const poolDb = getPoolDb();
  return poolDb.transaction(async (tx) => work(tx));
}

/**
 * Executes a multi-step unit of work inside a PostgreSQL transaction with
 * transaction-scoped tenant context (`set_config(..., true)` === `SET LOCAL`).
 * Safe for Neon pooled connections because context automatically clears at
 * COMMIT or ROLLBACK and cannot leak across requests.
 */
export async function withTenantTransaction<T>(
  organizationId: string,
  work: (tx: Parameters<Parameters<PoolDatabase["transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  const trimmedOrgId = organizationId.trim();
  if (!trimmedOrgId) {
    throw new Error("withTenantTransaction requires a non-empty organizationId.");
  }

  return withTransaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.current_org_id', ${trimmedOrgId}, true)`,
    );
    await tx.execute(
      sql`SELECT set_config('app.system_job_scope', '', true)`,
    );
    return work(tx);
  });
}

/**
 * Executes an authorized background job or webhook transaction with a narrowly
 * scoped transaction-local system scope flag (`set_config(..., true)`).
 */
export async function withSystemJobTransaction<T>(
  scope: SystemJobScope,
  work: (tx: Parameters<Parameters<PoolDatabase["transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  return withTransaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_org_id', '', true)`);
    await tx.execute(sql`SELECT set_config('app.system_job_scope', ${scope}, true)`);
    return work(tx);
  });
}
