# Technical Feasibility & Architecture Evaluation

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

---

## 1. Architecture Philosophy: Modular Monolith

The platform will be built as a **single Next.js (App Router) Modular Monolith** deployed on Vercel with Neon PostgreSQL. This minimizes operational overhead, avoids distributed-transaction failures, simplifies local development, and delivers clean domain boundaries that can be extracted later only if scale truly warrants it.

**Explicitly Excluded from MVP Infrastructure:**
- No Redis / BullMQ / Sidekiq / Kafka / RabbitMQ
- No separate microservice API backend
- No Kubernetes / Docker Compose orchestration
- No Elasticsearch / OpenSearch (Postgres indexed ILIKE/trigram suffices for MVP scale)
- No S3/R2 object storage requirement until file proof uploads are scoped

---

## 2. Technology Stack Evaluation

| Layer | Choice | Verdict | Key Feasibility Notes & Constraints |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js (App Router) + TypeScript | **Highly Feasible** | Server Components for fast read-heavy tables/dashboards; Server Actions & Route Handlers for mutations/webhooks/cron. Strict TypeScript prevents cross-module drift. |
| **Database** | Neon PostgreSQL | **Highly Feasible** | Serverless Postgres with branching (great for preview/staging), built-in PgBouncer pooling (`DATABASE_URL`), and unpooled endpoint (`DATABASE_URL_UNPOOLED`) for `drizzle-kit` migrations. Scale-to-zero incurs ~300–500ms cold start after idle—acceptable for SMB SaaS ops. |
| **ORM** | Drizzle ORM + `@neondatabase/serverless` | **Highly Feasible** | Zero-runtime-overhead SQL-like query builder with strong TypeScript inference. **Dual-driver strategy required** (see Section 3). |
| **Auth & Multi-Tenancy** | Better Auth + Organization Plugin + `createAccessControl` | **Highly Feasible** | Native support for organizations, memberships, invitations, active org switching, and declarative RBAC statements (`hasPermission`). Backed directly by Drizzle/Postgres tables. |
| **Email** | Resend API | **Highly Feasible** | Simple REST/SDK API, delivery webhooks with automatic retries, React Email template compatibility. Default 10 req/s rate limit; free tier 100/day, 3,000/month. |
| **Messaging** | Telegram Bot API | **Highly Feasible** | Free standard HTTPS API with bot token auth, instant push webhooks secured via `X-Telegram-Bot-Api-Secret-Token`, generous limits for operational alerts. |
| **Styling** | Tailwind CSS | **Highly Feasible** | Fast, predictable utility styling with strict design tokens (CSS variables) for typography, spacing, and semantic colors. |
| **Scheduled Jobs** | Vercel Cron Jobs -> `CRON_SECRET` Route Handlers | **Feasible with Plan Constraint** | **Hobby (Free) limit:** max 2 cron jobs, once-daily cadence only. **Pro limit:** max 40 jobs, unlimited frequency. Production deployments only (see Section 6). |

---

## 3. Database Driver Strategy (Neon + Drizzle)

Using the right `@neondatabase/serverless` adapter avoids both connection exhaustion and broken interactive transactions:

1. **`drizzle-orm/neon-http` (Stateless HTTP):**
   - Use for **Server Component reads**, dashboards, list views, and single-statement writes.
   - Zero persistent TCP/WebSocket connections—eliminates Next.js dev hot-reload pool exhaustion.
2. **`drizzle-orm/neon-serverless` (`Pool` over WebSocket):**
   - Use exclusively for **interactive multi-step ACID transactions**, such as:
     - Recording payment + updating sale balance + activating/renewing subscription + inserting `subscription_periods` + updating `renewal_events` + enqueuing `notifications` + inserting `activity_logs`.
     - Recording refund + updating payment/sale status + optional cancellation + audit log.
   - Requires `ws` constructor in Node runtimes lacking global WebSocket support.
3. **`DATABASE_URL` vs. `DATABASE_URL_UNPOOLED`:**
   - Runtime uses the **pooled** connection string (`DATABASE_URL`).
   - `drizzle-kit` migrations use the **unpooled** direct connection string (`DATABASE_URL_UNPOOLED`).

---

## 4. Recommended Modular Monolith Structure (Target for Phase 1+)

*Note: Do not create any of these directories or files during Phase 0.*

```text
src/
├── app/
│   ├── (auth)/              # Sign in, sign up, invite accept
│   ├── (dashboard)/         # Authenticated org-scoped app routes
│   ├── api/
│   │   ├── auth/[...all]/   # Better Auth handler
│   │   ├── cron/            # CRON_SECRET protected jobs
│   │   └── webhooks/        # Resend & Telegram webhooks
├── db/
│   ├── index.ts             # neon-http client
│   ├── tx.ts                # neon-serverless Pool client for ACID transactions
│   └── schema/              # Drizzle schema split by domain
├── modules/
│   ├── auth/                # Better Auth config, access control statements
│   ├── organizations/       # Org setup, base currency lock, settings
│   ├── customers/           # CRUD, Telegram link token flow
│   ├── catalog/             # Products & plans
│   ├── sales/               # Sales, sale items, discount/tax calc
│   ├── subscriptions/       # Lifecycle state machine, periods, pauses
│   ├── renewals/            # Manual & automated renewal workflows
│   ├── payments/            # Payment recording, refunds, FX snapshots
│   ├── currency/            # Exchange rate ledger, ISO 4217 minor unit math
│   ├── notifications/       # Settings, outbox queue, Resend & Telegram adapters
│   ├── reports/             # Aggregations (MRR, expiring, currency-wise, base)
│   └── audit/               # Append-only activity_logs writer/reader
└── lib/                     # Shared validation (Zod), crypto helpers, date/tz utils
```

Each domain module exposes explicit service/repository functions that **require `organizationId` as a mandatory parameter**—never trusting client-supplied IDs without server-side session verification.

---

## 5. Multi-Tenant Isolation & Authorization Architecture

### 5.1 Tenant Model & Organization Switching
- Shared-database, shared-schema multi-tenancy with mandatory `organization_id` discriminator on **every** business table (`NOT NULL`, foreign key to `organizations.id`, leading column in composite indexes).
- Users belong to one or more organizations via `memberships` (managed via Better Auth Organization plugin).
- Active tenant context is stored in the authenticated server session (`activeOrganizationId`). Organization switching validates membership before updating session state and revalidating Next.js route caches.

### 5.2 Defense-in-Depth Isolation Rules
1. **Server-Side Session Resolution:** Every Server Action, Route Handler, and Server Component calls a central `requireTenantContext()` helper resolving `{ userId, organizationId, role }`.
2. **Mandatory Org-Scoped Queries:** Repository functions accept `orgId` explicitly and include `eq(table.organizationId, orgId)` in every `SELECT`, `UPDATE`, and `DELETE`.
3. **Cross-Tenant Entity Linking Prevention:** When creating a `sale` or `subscription`, all referenced foreign keys (`customer_id`, `plan_id`, `sale_item_id`, `payment_id`) are verified to belong to the **same `organization_id`** (enforced via service checks in MVP, plus composite unique constraints `(organization_id, id)` for composite FKs where warranted).
4. **RBAC Enforcement:** Better Auth `createAccessControl` maps the 5 MVP roles (`owner`, `admin`, `manager`, `staff`, `viewer`) to declarative resource-action statements across: `organization`, `member`, `customer`, `catalog`, `sale`, `subscription`, `payment`, `refund`, `notification`, `report`, `audit`.
5. **Phase 2 Hardening (Planned):** PostgreSQL Row-Level Security (RLS) policies setting `app.current_org_id` per transaction connection for database-level backstop isolation.

---

## 6. Multi-Currency & Financial Precision Architecture

- **Integer Minor Units Only:** Store all monetary amounts as `bigint` integer minor units respecting ISO 4217 exponents (e.g., `USD`/`EUR`/`GBP`/`BDT` = 2 decimals -> `$10.50` stored as `1050`; `JPY`/`KRW` = 0 decimals; `KWD`/`BHD` = 3 decimals). Never use JavaScript `number` floats or SQL `real`/`double precision` for money.
- **High-Precision FX Rates:** Store exchange rates in `exchange_rates.rate_to_base` as `numeric(18, 8)`.
- **Append-Only Historical Rates:** `exchange_rates` rows are **never updated or deleted**. Recording a new rate inserts a new row with `effective_at` timestamp and optional `source` (`manual` or `api_feed`).
- **Immutable Transaction Snapshots:** Every `sales`, `sale_items`, `subscription_periods`, `payments`, and `refunds` row captures:
  - `currency` (ISO 4217 3-letter code)
  - `exchange_rate_to_base` (`numeric(18, 8)`)
  - `*_base_minor` (`bigint`, converted at transaction time using deterministic half-up rounding)
- **Base Currency Lock:** `organizations.base_currency` cannot be modified once any financial record (`sales`, `payments`, `refunds`) exists for that organization.
- **Reporting Consistency:**
  - *Currency-wise reports* sum native `amount_minor` grouped by `currency`.
  - *Consolidated base-currency reports* sum immutable `amount_base_minor` snapshots—guaranteeing historical monthly reports never shift when exchange rates change.

---

## 7. Scheduled Jobs & Outbox Pattern (No Redis)

### 7.1 Job Design
1. **`/api/cron/expiry-monitor`** — Runs daily (or hourly on Vercel Pro):
   - Detects expiring subscriptions across orgs (respecting each org's IANA timezone).
   - Transitions `active` -> `past_due` -> `expired` (or `canceled` if `cancel_at_period_end = true`).
   - Opens automated-workflow `renewal_events` and enqueues deduplicated `notifications` rows.
2. **`/api/cron/notification-dispatcher`** — Dispatches queued/retryable rows from `notifications` outbox (or chained directly after expiry monitor on Vercel Hobby):
   - Uses conditional status claiming (`queued` -> `processing`) with `locked_at` timeout recovery to avoid concurrent double-sends.
   - Respects Resend (10 req/s) and Telegram (1 msg/s per chat, ~30 msg/s global) pacing.
   - Implements exponential backoff retry (`next_retry_at`) up to `max_attempts`, then marks `dead_letter`.

### 7.2 Vercel Hobby vs. Pro Constraint
- **Vercel Hobby (Free):** Allows **at most 2 cron jobs**, restricted to **once per day** UTC cadence (sub-daily cron expressions fail build/deployment). On Hobby, combine expiry monitoring + initial notification dispatch into 1 daily cron job (and trigger immediate transactional notifications like `payment_received` / `renewal_confirmed` synchronously via `after()` / background best-effort write to outbox with immediate attempt).
- **Vercel Pro:** Allows **40 cron jobs** with unlimited frequency—enabling separate hourly/15-minute outbox dispatchers and timezone-accurate morning reminder windows.
- **Alternative Free Option (If Sub-Daily Needed Before Upgrading):** External standards-compliant HTTP cron scheduler calling the exact same `Authorization: Bearer <CRON_SECRET>` Route Handler. No architecture changes required.

---

## 8. Deployment & Environment Feasibility

- **Hosting:** Vercel (Production, Preview branches paired with Neon DB branches).
- **Database:** Neon PostgreSQL (Free/Launch tier suitable for MVP; upgrade compute autoscaling as concurrent tenants grow).
- **CI/CD:** Git-based deploy previews with automated typecheck, lint, unit/integration tests, and controlled `drizzle-kit` migration step (never auto-dropping columns).
- **Observability:** Structured JSON logs, Sentry (optional in Phase 2), Neon query metrics, plus internal `activity_logs` and `notifications` delivery tables for business-level debugging.
- **Cost Efficiency:** Zero always-on workers, zero Redis/broker fees, pay-as-you-grow serverless footprint—ideal for validating an SMB SaaS product.
