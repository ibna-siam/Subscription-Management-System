# Phase 0 Gap Analysis & Architectural Corrections

**Document Status:** Phase 1 — Final  
**Date:** 2027-01-01  
**Purpose:** Identify and correct architectural, database, security, financial, and infrastructure gaps in the Phase 0 baseline before writing Phase 1 production code.

---

## Summary of Phase 0 Gaps & Phase 1 Corrections

| Area | Phase 0 Baseline Proposal | Identified Gap / Defect | Phase 1 Correction |
| :--- | :--- | :--- | :--- |
| **A. Better Auth & RBAC** | Proposed Better Auth Organization plugin **plus** custom `roles`, `permissions`, `role_permissions`, and separate `organizations`/`memberships` tables. | **Duplicate source of truth.** Better Auth Organization plugin natively owns `organization`, `member` (with `role`), and `invitation`, and evaluates static roles via `createAccessControl`. Parallel custom tables cause sync drift and authorization bugs. | Use **Better Auth native tables** (`user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`) extended via `additionalFields`, plus static 5-role `createAccessControl` (`owner`, `admin`, `manager`, `staff`, `viewer`). Zero redundant RBAC/org tables. |
| **B. Multi-Tenant Security & RLS** | Proposed `requireTenantContext()` and mentioned Phase 2 Postgres RLS (`app.current_org_id`). | Did not specify IDOR validation rules, membership re-verification against `session.activeOrganizationId`, or **Neon PgBouncer pooling constraints** for RLS session variables. | Implement strict server-side `requireOrganizationContext()` verifying live `member` row on every request; require `organizationId` in every repository signature; document exact `SET LOCAL` transaction-scoped requirements for future Phase 2 RLS (and explicitly do **not** claim RLS is active in Phase 1). |
| **C. Notification Reliability** | Outlined `notifications` table with `locked_at` and `idempotency_key`. | Lacked atomic SQL claiming semantics (`FOR UPDATE SKIP LOCKED`), explicit lease expiration (`locked_until`), structured provider response metadata, and transactional outbox coupling rules. | Document complete Phase 2 Transactional Outbox specification (atomic claim query, lease recovery, jittered backoff, dead-letter handling) without building Phase 2 tables in Phase 1. |
| **D. Multi-Currency & FX** | Proposed `from_currency`, `to_currency`, `rate numeric(18,8)` and minor-unit `bigint`. | `from_currency`/`to_currency` lacked explicit `base_currency`/`quote_currency` convention and check against self-rates (`USD -> USD`); rounding algorithm and exact non-float BigInt decimal math rules needed formal specification. | Standardize `exchange_rates` on `base_currency` + `quote_currency` (`1 base = rate quote`, `CHECK (rate > 0)`, `CHECK (base_currency <> quote_currency)`), pure `BigInt` scaled fixed-point FX math (zero JS floats), deterministic `HALF_UP` rounding, and `base_currency_locked_at` policy boundary. |
| **E. Scheduler Architecture** | Assumed `vercel.json` `crons` (`GET` UTC-only) as primary scheduler. | **Vercel Cron Jobs is now designated a legacy feature** by Vercel, superseded by **Vercel Schedules** (`schedules` block/SDK, IANA timezones, `POST` default, dashboard pause/trigger). Coupling business logic to legacy Cron headers/GET semantics creates lock-in. | Design a **scheduler-independent job execution boundary** for Phase 2: pure TypeScript domain job runners triggered by thin `CRON_SECRET`-verified HTTP adapters supporting Vercel Schedules, legacy Cron, QStash, or standard HTTP timers. |

---

## Detailed Gap Analyses

### A. Better Auth and RBAC Consolidation (See ADR-001)

#### Problem in Phase 0
Phase 0 `PRD.md` Section 5.1 listed 19 entities including custom `organizations`, `memberships`, `roles`, `permissions`, and `role_permissions` alongside Better Auth. In Better Auth v1.x:
1. The core schema manages `user`, `session`, `account`, and `verification`.
2. The `organization` plugin extends `session` with `activeOrganizationId` and manages `organization`, `member` (storing `role`), and `invitation`.
3. Static role hierarchies and granular resource-action matrices are natively defined in code via `createAccessControl` (`better-auth/plugins/access`) and passed into `organization({ ac, roles })`.
4. Dynamic database-stored custom roles (`organizationRole` table via `dynamicAccessControl`) are explicitly **out of scope** for Phase 1 ("Do not implement dynamic custom-role creation UI in Phase 1").

Maintaining custom `roles`, `permissions`, and `role_permissions` tables in Phase 1 would create two competing permission engines with zero functional benefit.

#### Phase 1 Correction
- **Single Identity & Membership Source:** Better Auth's `organization`, `member`, and `invitation` tables are the sole canonical tables.
- **Safe Schema Extension:** Extend `organization` via Better Auth's `schema.organization.additionalFields` (and matching Drizzle columns) to store `baseCurrency`, `baseCurrencyLockedAt`, `timezone`, `contactEmail`, `contactPhone`, `contactAddress`, and `updatedAt`.
- **5 Static Roles via `createAccessControl`:** Define `owner`, `admin`, `manager`, `staff`, and `viewer` across all 11 required resources (`organization`, `members`, `customers`, `products`, `sales`, `subscriptions`, `renewals`, `payments`, `reports`, `settings`, `activity_logs`) while also preserving Better Auth's internal plugin resource keys (`member`, `invitation`) mapped identically to `members` so native invitation/member endpoints enforce the exact same hierarchy.

---

### B. Multi-Tenant Security & PostgreSQL RLS Pooling Constraints (See ADR-002)

#### Centralized Server-Side Tenant Context
Client inputs (headers, query strings, JSON body `organizationId`, URL params) are **never** trusted as authorization proof. Every protected server operation executes:
1. **`requireSession()`**: Validates Better Auth session cookie/token via `auth.api.getSession({ headers })`.
2. **`requireTenantContext()`**:
   - Reads `session.activeOrganizationId`.
   - Queries `member` + `organization` directly in Postgres where `member.userId = session.user.id AND member.organizationId = session.activeOrganizationId`.
   - Rejects immediately (`403 Forbidden` / onboarding redirect) if membership was revoked or organization does not exist—even if a stale `activeOrganizationId` remains on the session row.
3. **`requirePermission(ctx, permissionRequest)`**: Evaluates role statements deterministically on the server and blocks privilege escalation (e.g., an `admin` cannot assign `owner` or modify/remove an `owner`; `staff` cannot invite or change roles).
4. **Repository Contract**: Every application repository (`exchangeRatesRepo`, `activityLogsRepo`, etc.) requires `organizationId: string` as a non-optional parameter and scopes all `WHERE` clauses with `eq(table.organizationId, organizationId)`—preventing Insecure Direct Object Reference (IDOR) even when an entity UUID is guessed.

#### Evaluation of PostgreSQL RLS with Neon Connection Pooling
- **Current Phase 1 Status:** PostgreSQL Row-Level Security (RLS) is **NOT active** in Phase 1. Tenant isolation is enforced by centralized server guards, mandatory repository scoping, and verified by automated cross-tenant integration tests.
- **Future Phase 2 RLS Requirements on Neon:**
  - Neon's pooled connection string (`-pooler`, PgBouncer in **transaction mode**) multiplexes backend Postgres connections across tenants between transactions.
  - Using session-level `SET app.current_org_id = '...'` on a pooled connection is **unsafe** because the variable can persist to the next borrower or hit a different backend connection on the next statement.
  - Similarly, `neon-http` executes single stateless HTTP queries without multi-statement session affinity.
  - Therefore, enabling RLS in Phase 2 **requires** executing tenant queries inside an explicit transaction block (`BEGIN; SELECT set_config('app.current_org_id', $1, true); ... COMMIT;`) using `neon-serverless` `Pool` (or Drizzle's `db.transaction()`), where the third argument `is_local = true` (`SET LOCAL`) guarantees automatic reset at transaction end. This validation is tracked as REA unknown `unk_fcd0aa3d835cf5ea1ce5c17e510339f2f61f7372d3a59345fc84b77ceff6fc46`.

---

### C. Notification Reliability Design (Phase 2 Blueprint — Not Implemented in Phase 1)

When `notifications` is implemented in Phase 2, it must satisfy these production guarantees without introducing Redis/BullMQ:
1. **Transactional Outbox Insertion:** Business mutations (e.g., recording a payment or transitioning a subscription to `past_due`) insert into `notifications` **within the same `neon-serverless` `Pool` ACID transaction** as the domain state change. No notification is lost if the process crashes post-commit, and no phantom notification is sent if the transaction rolls back.
2. **Idempotency Key:** `UNIQUE (idempotency_key)` formatted as `{orgId}:{entityType}:{entityId}:{eventType}:{channel}:{windowKey}` using `ON CONFLICT (idempotency_key) DO NOTHING`.
3. **Atomic Job Claiming & Concurrent Execution Protection:**
   ```sql
   WITH claimed AS (
     SELECT id
     FROM notifications
     WHERE (
       status IN ('queued', 'retry_scheduled')
       AND next_attempt_at <= NOW()
     ) OR (
       status = 'processing'
       AND lease_expires_at <= NOW()
     )
     ORDER BY next_attempt_at ASC
     LIMIT $1
     FOR UPDATE SKIP LOCKED
   )
   UPDATE notifications n
   SET status = 'processing',
       worker_id = $2,
       locked_at = NOW(),
       lease_expires_at = NOW() + INTERVAL '2 minutes',
       attempt_count = n.attempt_count + 1
   FROM claimed
   WHERE n.id = claimed.id
   RETURNING n.*;
   ```
4. **Lease Expiration:** `lease_expires_at` (e.g., 2 minutes, exceeding provider HTTP timeout) allows crashed serverless workers' stuck `processing` rows to be safely reclaimed once the lease expires.
5. **Retry Backoff with Jitter:** Honor provider `Retry-After` / `parameters.retry_after` on HTTP `429`; otherwise compute `baseDelay * 2^(attempt - 1) + randomJitter` (`1m`, `5m`, `15m`, `1h`, `6h`).
6. **Dead-Letter Handling:** Permanent 4xx errors (`403 bot blocked`, `email.bounced`) transition immediately to `failed_permanent`; transient errors exceeding `max_attempts` (default `5`) transition to `dead_letter` for operator inspection and manual replay in Notification Center.
7. **Provider Response Tracking:** Persist `provider_message_id`, HTTP status code, sanitized provider error code/summary, `sent_at`, and webhook-confirmed `delivered_at` / `bounced_at`.

---

### D. Multi-Currency & FX Arithmetic Corrections (See ADR-003)

1. **ISO 4217 Metadata & Minor-Unit Exponents:**
   - Phase 1 ships first-class metadata for the 6 initial currencies (`BDT`, `USD`, `EUR`, `GBP`, `INR`, `JPY`) plus reference three-decimal currencies (`KWD`, `BHD`, `OMR`) and common global ISO 4217 codes so zero-, two-, and three-decimal conversion rules are proven and extensible.
2. **Zero Floating-Point Money Math:**
   - Monetary values are represented strictly as `bigint` integer minor units (e.g., `$12.50 USD` = `1250n`, `¥1,500 JPY` = `1500n`, `1.250 KWD` = `1250n`).
   - Exchange rates are validated as canonical positive decimal strings matching `^\d+(\.\d{1,8})?$` (stored in Postgres as `numeric(18, 8)`), parsed into scaled `BigInt` (`RATE_SCALE = 100_000_000n`, i.e., $10^8$) in TypeScript.
3. **Explicit Conversion Direction:**
   - Every `exchange_rates` row stores `base_currency` and `quote_currency` with explicit semantics:
     `1 unit of base_currency = exchange_rate units of quote_currency` (major units).
   - Converting `amountMinor` from `sourceCurrency` (`exponent = Es`) to `targetCurrency` (`exponent = Et`):
     - **Direct (`source == base_currency`, `target == quote_currency`):**
       $$\text{targetMinor} = \text{roundHalfUp}\left(\frac{\text{amountMinor} \times \text{rateScaled} \times 10^{E_t}}{10^8 \times 10^{E_s}}\right)$$
     - **Inverse (`source == quote_currency`, `target == base_currency`):**
       $$\text{targetMinor} = \text{roundHalfUp}\left(\frac{\text{amountMinor} \times 10^8 \times 10^{E_t}}{\text{rateScaled} \times 10^{E_s}}\right)$$
   - All multiplication, division, and `HALF_UP` remainder checks execute purely in `BigInt`—zero `Number` precision loss at any magnitude.
4. **Immutable Append-Only Ledger & Base Currency Lock Boundary:**
   - `exchange_rates` exposes **only** `insert` and `select` repository operations. Corrections append a newer row with an updated `effective_at` timestamp (or current timestamp), leaving prior records intact.
   - `organization.baseCurrencyLockedAt`: Nullable timestamp policy boundary. In Phase 1 (before financial transactions exist), owners/admins can update `baseCurrency` only while `baseCurrencyLockedAt IS NULL` (and no posted financial transactions exist). Phase 2's first posted `sale`/`payment` sets `baseCurrencyLockedAt = NOW()` atomically inside the posting transaction.

---

### E. Scheduler Architecture Re-Evaluation (See ADR-004)

1. **Official Vercel Status Finding:**
   - Vercel now classifies **Vercel Cron Jobs (`crons` array in `vercel.json`) as a legacy feature**.
   - Its successor, **Vercel Schedules** (`schedules` dictionary in `vercel.json` or managed via Vercel Dashboard/SDK), introduces per-schedule IANA timezones (solving DST drift), `POST` requests by default (unlike legacy `GET`), non-production environment targeting, execution history, and pause/trigger-on-demand without redeployment.
2. **Scheduler-Independent Phase 2 Design:**
   - Do **not** embed cron syntax, Vercel-specific headers, or HTTP request parsing inside domain services.
   - Structure Phase 2 background jobs as pure application use-cases (`runExpiryMonitorJob({ now, batchSize, correlationId })`, `runNotificationDispatcherJob({ now, batchSize, correlationId })`).
   - Expose thin HTTP trigger Route Handlers accepting `POST` (for Vercel Schedules / Upstash QStash / GitHub Actions) and `GET` (for backward compatibility with legacy Vercel Cron) guarded solely by timing-safe `Authorization: Bearer <CRON_SECRET>` validation.
   - Reserve `CRON_SECRET` in Phase 1 `.env.example` and server environment validation schema without deploying active cron jobs prematurely in Phase 1.
