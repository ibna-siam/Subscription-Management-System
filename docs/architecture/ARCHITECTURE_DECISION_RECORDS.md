# Architecture Decision Records (ADRs)

**Document Status:** Phase 1 — Final  
**Date:** 2027-01-01

---

## ADR-001: Use Native Better Auth Organization Schema & Static `createAccessControl` Without Duplicate RBAC Tables

- **Status:** Accepted (Phase 1 — supersedes Phase 0 custom `roles`/`permissions`/`role_permissions`/`memberships` draft tables)
- **Context:** Phase 0 drafted 19 logical entities including custom `organizations`, `memberships`, `roles`, `permissions`, and `role_permissions` tables while also selecting Better Auth + Organization plugin. Official Better Auth v1.x already creates `organization`, `member` (`role` column), and `invitation`, tracks `session.activeOrganizationId`, and enforces declarative permission statements through `createAccessControl`. Dynamic custom-role creation UI is explicitly out of scope for Phase 1.
- **Decision:**
  1. Use Better Auth's native `user`, `session`, `account`, `verification`, `organization`, `member`, and `invitation` tables as the sole canonical identity, membership, and invitation store.
  2. Extend `organization` via `schema.organization.additionalFields` (mirrored in Drizzle `src/db/schema/auth.ts`) for `baseCurrency`, `baseCurrencyLockedAt`, `timezone`, `contactEmail`, `contactPhone`, `contactAddress`, and `updatedAt`.
  3. Define the 5 roles (`owner`, `admin`, `manager`, `staff`, `viewer`) across all 11 domain resources statically via `createAccessControl` in `src/modules/rbac/permissions.ts`.
  4. Do **not** create redundant custom `roles`, `permissions`, `role_permissions`, or duplicate `memberships` tables.
- **Consequences:** Single source of truth for identity and authorization; zero dual-write sync bugs; native invitation and active-org switching compatibility; clean migration path to Better Auth `dynamicAccessControl` (`organizationRole` table) in Phase 3 if per-tenant custom roles are ever requested.

---

## ADR-002: Server-Verified Tenant Context Now; Transaction-Scoped PostgreSQL RLS Deferred to Phase 2

- **Status:** Accepted
- **Context:** Every multi-tenant SaaS must prevent cross-tenant data leakage and IDOR attacks. PostgreSQL Row-Level Security (RLS) is a valuable defense-in-depth layer, **but** Neon's pooled runtime connection (`-pooler`) runs PgBouncer in transaction mode, and `neon-http` executes stateless single HTTP requests without session state persistence across statements. Claiming RLS works without transaction-scoped `SET LOCAL` verification creates a false sense of security.
- **Decision:**
  1. Implement mandatory centralized server-side tenant resolution (`requireTenantContext()`) that validates the authenticated session, verifies live membership in Postgres for `session.activeOrganizationId`, and passes `organizationId` explicitly into every business repository call.
  2. Never trust client-supplied `organizationId` parameters for authorization; if a client passes an `organizationId` or entity ID, verify it matches the server-resolved active membership or belongs to that `organizationId`.
  3. Do **not** claim PostgreSQL RLS is active in Phase 1. Document exact transaction-scoped `SELECT set_config('app.current_org_id', $1, true)` (`SET LOCAL`) requirements over `neon-serverless` `Pool` for Phase 2 hardening.
- **Consequences:** Explicit, testable, deterministic tenant isolation in Phase 1 backed by cross-tenant negative integration tests, with zero PgBouncer session-variable leakage risk.

---

## ADR-003: Dual Neon Serverless Driver Strategy (`neon-http` + `neon-serverless` `Pool`)

- **Status:** Accepted
- **Context:** `drizzle-orm/neon-http` offers ultra-low-overhead stateless HTTP queries that never exhaust connection pools during Next.js hot reload or serverless bursts, but does not support interactive multi-statement ACID transactions (`BEGIN ... SELECT FOR UPDATE ... INSERT ... COMMIT`). Conversely, `drizzle-orm/neon-serverless` (`Pool` over WebSockets) supports full interactive Postgres transactions. Migrations require an unpooled direct connection (`DATABASE_URL_UNPOOLED`).
- **Decision:** Use `neon-http` for standard stateless reads and single-statement writes, `neon-serverless` `Pool` (`withTransaction()`) for multi-step atomic mutations (such as role updates with last-owner checks + audit logging), and `DATABASE_URL_UNPOOLED` exclusively in `drizzle.config.ts`.
- **Consequences:** Fast stateless reads, full ACID transactional safety where invariants span multiple statements, and safe DDL migrations.

---

## ADR-004: Pure `BigInt` Minor-Unit Money & Scaled Fixed-Point FX Arithmetic

- **Status:** Accepted
- **Context:** JavaScript IEEE 754 `number` floats (`0.1 + 0.2 !== 0.3`) introduce silent rounding errors in multi-currency conversions, and assuming 2 decimal places corrupts 0-decimal (`JPY`) and 3-decimal (`KWD`) ISO 4217 currencies.
- **Decision:**
  1. Represent all monetary quantities as `bigint` minor units paired with an ISO 4217 currency metadata registry (`exponent` 0, 2, or 3).
  2. Store exchange rates in Postgres `exchange_rates` as `numeric(18, 8)` with explicit direction `1 base_currency = rate quote_currency`, `CHECK (rate > 0)`, and `CHECK (base_currency <> quote_currency)`.
  3. Perform all FX conversions in TypeScript using pure `BigInt` rational arithmetic scaled by $10^8$ (`100_000_000n`) with deterministic half-away-from-zero (`HALF_UP`) rounding.
  4. Enforce append-only semantics on `exchange_rates` (corrections insert new rows) and provide `baseCurrencyLockedAt` on `organization` so Phase 2 financial postings lock base currency permanently.
- **Consequences:** Bit-exact, reproducible FX calculations across all ISO 4217 exponents and immutable historical auditability.

---

## ADR-005: Scheduler-Independent Job Boundary Preparing for Vercel Schedules

- **Status:** Accepted
- **Context:** Phase 0 assumed `vercel.json` `crons`. Official Vercel documentation now marks **Vercel Cron Jobs as a legacy feature**, superseded by **Vercel Schedules** (which adds IANA timezone awareness, `POST` defaults, dashboard pause/run-now, and execution history).
- **Decision:** Keep Phase 1 free of premature background jobs while reserving `CRON_SECRET` in environment validation, and mandate that Phase 2 scheduled jobs (expiry monitor, notification outbox dispatcher) be written as pure TypeScript domain services invoked by thin `CRON_SECRET`-authenticated HTTP handlers supporting both `POST` (Vercel Schedules / QStash) and `GET` (legacy Cron).
- **Consequences:** Zero vendor lock-in to legacy `vercel.json` crons and straightforward local/integration testing of Phase 2 jobs.
