# Phase 3: PostgreSQL Row-Level Security (RLS) Design

**Status:** Implemented & locally verified on real PostgreSQL (PGlite `NOBYPASSRLS` role). **Not yet applied to live Neon** (awaiting dedicated Neon project and explicit approval).

---

## 1. Architecture Overview

Repository-level tenant isolation (`requireTenantContext()`) remains the primary application guard. PostgreSQL Row-Level Security (RLS) adds **database-level defense-in-depth** via [0002_rls_tenant_isolation.sql](../../drizzle/manual/0002_rls_tenant_isolation.sql).

### Why `drizzle/manual/`?
Placing the RLS DDL in `drizzle/manual/0002_rls_tenant_isolation.sql` preserves Drizzle's auto-generated migration journal (`drizzle/meta/_journal.json`) so `npm.cmd run db:check` remains clean, while keeping RLS rollout under explicit human approval after `0000_long_norman_osborn.sql` and `0001_numerous_devos.sql`.

---

## 2. Transaction-Scoped Context (Neon Pooling Safety)

Neon's pooled endpoint (`-pooler`) uses PgBouncer-compatible transaction pooling. Setting a session-scoped variable (`SET app.current_org_id = ...`) would leak tenant identity across unrelated HTTP requests sharing a pooled connection.

Instead, all RLS policies read transaction-local settings via `NULLIF(current_setting('app.current_org_id', true), '')`, and application code sets them using `set_config(..., true)` (equivalent to `SET LOCAL`) inside `src/db/client.ts`:

- `withTenantTransaction(organizationId, work)` — sets `app.current_org_id = organizationId` and clears `app.system_job_scope = ''` for the current transaction only. Both automatically clear on `COMMIT` or `ROLLBACK`.
- `withSystemJobTransaction(scope, work)` — clears `app.current_org_id = ''` and sets `app.system_job_scope` to one of:
  - `expiry_monitor`
  - `notification_dispatcher`
  - `webhook_delivery`
  - `auth_audit`

---

## 3. Protected Tables (14 Organization-Scoped Tables)

### Strict Tenant Isolation (No System Job Bypass)
- `exchange_rates`
- `sales`
- `sale_items`
- `payments`
- `refunds`

### Tenant Isolation + Narrow Authorized System-Job / Audit Scopes
- `activity_logs` — allows `auth_audit` for nullable `organization_id` auth events and job/webhook audit inserts.
- `customers` — `expiry_monitor` read-only; `webhook_delivery` read/write (Telegram `/start <token>` linking).
- `products`, `plans`, `subscription_periods`, `notification_settings` — `expiry_monitor` read-only.
- `subscriptions`, `renewal_events` — `expiry_monitor` read/write.
- `notifications` — `expiry_monitor`, `notification_dispatcher`, `webhook_delivery` read/write.

---

## 4. Runtime Role Requirement

PostgreSQL superusers and table owners bypass RLS unless `FORCE ROW LEVEL SECURITY` is enabled (and superusers always bypass RLS). The script creates a non-superuser role:

```sql
CREATE ROLE app_tenant_user NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
```

In production, execute tenant-scoped database transactions using a login role that is `NOBYPASSRLS` (or `SET LOCAL ROLE app_tenant_user` inside `withTenantTransaction` if using a parent role granted membership in `app_tenant_user`).

---

## 5. Verification Status

- **Locally Verified (PGlite):** `tests/integration/phase3-rls-security.test.ts` runs as `SET ROLE app_tenant_user` and verifies:
  - Missing tenant context returns 0 rows on `SELECT` and rejects `INSERT`.
  - Org A cannot `SELECT`, `UPDATE`, `DELETE`, or spoof-`INSERT` Org B rows.
  - Transaction-local context clears cleanly after `COMMIT`.
  - Concurrent Org A and Org B transactions remain isolated.
  - `expiry_monitor` can read `customers` but sees `0` rows in `sales`.
- **Live Neon:** **Not yet verified** (no dedicated Neon project connected).
