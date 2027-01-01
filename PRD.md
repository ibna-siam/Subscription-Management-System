# Product Requirements Document (PRD)

**Product:** Subscription Management System (Multi-Tenant SaaS)  
**Document Version:** 1.1 (Updated in Phase 1 — Incorporates Phase 0 Gap Corrections)  
**Status:** Phase 1 Implemented · Phase 2 Awaiting Approval  
**Last Updated:** 2027-01-01  
**Authority:** This document is the **primary product specification**. Companion research reports live under `docs/research/` and technical specifications under `docs/architecture/`.

---

## 1. Executive Summary & Product Vision

The **Subscription Management System** is an operations-first, multi-tenant SaaS platform designed for businesses that sell and manage recurring subscriptions without relying on card-on-file payment gateway lock-in or assumed upstream vendor APIs.

It unifies customer management, product/plan catalogs, multi-currency sales, immutable payment/refund ledgers, a deterministic 7-state subscription lifecycle, manual and automated renewal workflows, configurable Email (Resend) and Telegram Bot API reminders, staff RBAC, business reporting, and append-only audit trails inside a single **Modular Monolith** built with Next.js (App Router), TypeScript, Neon PostgreSQL, Drizzle ORM, Better Auth, and Tailwind CSS.

### Core Product Differentiation
- **Internal Renewal Automation ≠ Third-Party Provider Automation:** The system automates expiry detection, reminder scheduling, renewal queue creation, and period roll-forward internally, while flagging `upstream_action_required` for resold third-party accounts rather than falsely assuming upstream APIs exist.
- **Honest Multi-Currency Ledger:** Organization `base_currency` locks after the first financial transaction; historical `exchange_rates` are strictly append-only; every financial row stores immutable native + base FX snapshots using `bigint` minor units.
- **Dual-Channel Operational Reminders:** Native **Resend Email** and **Telegram Bot API** reminders with configurable timings, idempotency keys, webhook delivery tracking, and retry visibility.

---

## 2. Target Businesses & Personas

### Target Business Verticals
1. Digital subscription resellers
2. AI tool subscription sellers
3. Entertainment subscription sellers
4. Software license businesses
5. Physical membership businesses (gyms, clubs, coworking)
6. Other recurring subscription/service businesses

### Core User Personas & MVP Roles
| Role | Persona | Primary Responsibilities |
| :--- | :--- | :--- |
| **`owner`** | Business Founder | Full tenant control, base currency/timezone setup, billing/org deletion, ownership transfer, all financial & staff permissions. |
| **`admin`** | Operations Lead | Manages staff, notification channels, catalog, sales, renewals, payments, refunds, reports, and audit logs (cannot delete org or transfer ownership). |
| **`manager`** | Team Supervisor | Manages customers, catalog, sales, subscriptions, renewals, payments, refunds, reports, and follow-up queues. |
| **`staff`** | Sales / Support Rep | Creates customers, sales, records payments, manages follow-ups and renewals, triggers reminders. Cannot delete catalog, issue refunds, alter org/RBAC settings, or view full security audit logs. |
| **`viewer`** | Accountant / Auditor | Read-only access to dashboards, customers, subscriptions, payments, refunds, and reports. Zero mutation permissions. |

---

## 3. Functional Requirements (FR-1 to FR-12)

### FR-1: Authentication, Organizations & Multi-Tenancy
- Support user registration, sign-in, session management, and staff invitations via **Better Auth** + **Organization plugin**.
- Support one user belonging to multiple independent organizations (`memberships`) and switching active organization context securely server-side.
- Capture organization `name`, `slug`, IANA `timezone`, and ISO 4217 `base_currency` during onboarding.
- Lock `base_currency` permanently once the organization records its first `sale`, `payment`, or `refund`.
- Enforce strict tenant isolation: zero cross-tenant reads, writes, or entity linking across all endpoints.

### FR-2: Staff Management & RBAC
- Enforce the 5 MVP roles (`owner`, `admin`, `manager`, `staff`, `viewer`) via Better Auth `createAccessControl` statements covering: `organization`, `members` (aligned with internal Better Auth `member`/`invitation`), `customers`, `products`, `sales`, `subscriptions`, `renewals`, `payments`, `reports`, `settings`, and `activity_logs` (see [RBAC_PERMISSION_MATRIX.md](docs/architecture/RBAC_PERMISSION_MATRIX.md)).
- Use Better Auth's native `organization`, `member`, and `invitation` models as the single canonical source of truth—eliminating redundant custom `roles`, `permissions`, `role_permissions`, and duplicate `memberships` tables (see [PHASE_0_GAP_ANALYSIS.md](docs/research/PHASE_0_GAP_ANALYSIS.md) and ADR-001).
- Every mutation and sensitive read must verify permissions and role-hierarchy anti-escalation rules server-side (deny-by-default).
- Support inviting members, changing roles (except demoting/removing the last remaining `owner`), and revoking memberships.
- Dynamic custom RBAC role creation UI is deferred to Phase 3.

### FR-3: Customer Management
- Org-scoped CRUD for customers (`display_name`, `email`, `phone`, `telegram_username`, `telegram_chat_id`, `telegram_opt_in`, `email_opt_in`, `notes`, `is_archived`).
- Warn on duplicate email/phone within the same `organization_id` (same email permitted across distinct tenants).
- Provide secure, expiring, single-use `/start <token>` Telegram deep-link generation to bind `telegram_chat_id`.
- Soft-archive customers with historical sales/subscriptions rather than hard-deleting.

### FR-4: Product & Plan Catalog
- Manage `products` (`name`, `product_type`, `fulfillment_mode`, `upstream_provider_name`, `description`, `is_active`).
- Manage `plans` under products (`name`, `billing_interval`: `day`/`week`/`month`/`year`, `interval_count`, `currency`, `price_minor`, `default_grace_period_days`, `default_renewal_mode`, `is_active`).
- Price changes apply **only** to future sales and renewals; historical snapshots never change.
- Soft-archive products/plans (`is_active = false`) when referenced by historical records.

### FR-5: Sales Management
- Create `sales` with one or more `sale_items` referencing active org-scoped `plans` (single transaction currency per sale).
- Support line quantity, unit price override (role-gated), discount, tax, and notes.
- Snapshot `currency`, `exchange_rate_to_base` (`numeric(18, 8)`), and base totals (`*_base_minor`) at creation time.
- Support sale statuses: `draft`, `open`, `partially_paid`, `paid`, `partially_refunded`, `refunded`, `voided`.
- Support creating a sale alongside immediate full/partial payment in one streamlined UX flow.

### FR-6: Subscription Lifecycle Management
- Canonical 7-state machine stored on `subscriptions.status`:
  `draft` | `pending_payment` | `active` | `past_due` | `expired` | `paused` | `canceled`.
- **`Expiring Soon`** is a dynamic query view (`status = 'active'` and `current_period_end` within reminder window), **not** a mutated stored status.
- Maintain immutable billing period history in `subscription_periods` (`period_number`, `starts_at`, `ends_at`, price & FX snapshot, `status`).
- Enforce single currency per active subscription (currency changes require cancel + new subscription).
- Track `cancel_at_period_end`, `paused_at`, `grace_period_days`, `grace_ends_at`, `billing_anchor_day`, and `fulfillment_status` (`pending` / `fulfilled`) independently where applicable.
- Clamp month-end billing dates deterministically (e.g., Jan 31 + 1 month → Feb 28/29).

### FR-7: Manual & Automated Renewal Engine
- Support two renewal modes per subscription (`renewal_mode`):
  1. **`manual`**: Staff reviews expiring items, confirms customer intent, records payment, and triggers period creation.
  2. **`automated_workflow`**: Scheduled job detects expiring/due subscriptions, creates `renewal_events` (`UNIQUE (subscription_id, target_period_number)`), dispatches configured reminders, transitions overdue subscriptions to `past_due` / `expired`, and advances periods atomically once payment is recorded.
- Explicitly flag `upstream_action_required` for resold third-party products—**never** assume upstream vendor auto-renewal APIs.
- Period stacking rules:
  - Early/on-time renewal (`active`): new period starts at `current_period_end`.
  - Grace-period renewal (`past_due`): configurable org policy (`previous_period_end` default, or `payment_date`).
  - Reactivation (`expired`): new period starts at `activation_date`.
- Guarantee idempotency via DB unique constraints and ACID transactions (`neon-serverless` `Pool`).

### FR-8: Payments & Refunds Ledger
- Append-only financial ledger: payments are never overwritten or deleted; adjustments occur via `refunds`.
- Support partial payments, multiple payments per sale, `payment_method`, `reference_code`, `paid_at`, and notes.
- Handle cross-currency payments explicitly by recording both received (`amount_minor`, `currency`) and `settled_sale_currency_minor` plus base FX snapshot (`exchange_rate_to_base`, `amount_base_minor`).
- Enforce `sum(refunds.amount_minor) <= payment.amount_minor` inside an ACID transaction.
- Partial refunds leave subscriptions active unless staff explicitly chooses to cancel.

### FR-9: Multi-Currency & Exchange Rate Engine
- Store **all** monetary amounts as integer minor units (`bigint`) respecting ISO 4217 exponents (0, 2, or 3 decimals).
- Store exchange rates as `numeric(18, 8)` in an **append-only** `exchange_rates` table (`effective_at` timestamp, `source`). Never overwrite historical rows.
- Convert to base currency at transaction time with deterministic half-up rounding; store immutable snapshots on `sales`, `sale_items`, `subscription_periods`, `payments`, and `refunds`.
- Reports distinguish strictly between **Currency-Wise Native Totals** and **Base-Currency Consolidated Snapshots**.

### FR-10: Notifications (Email & Telegram)
- Support 8 configurable notification events per organization (`notification_settings`):
  1. `expiry_7d` (default `-7` days)
  2. `expiry_3d` (default `-3` days)
  3. `expiry_1d` (default `-1` day)
  4. `expiry_today` (default `0` days)
  5. `post_expiry` (default `+1` day)
  6. `payment_received` (event-triggered)
  7. `renewal_confirmed` (event-triggered)
  8. `payment_due` (event/overdue-triggered)
- All timings (`offset_days`), channel toggles (`email_enabled`, `telegram_enabled`), and templates are configurable per organization.
- Route all deliveries through the PostgreSQL `notifications` outbox with unique `idempotency_key`, exponential backoff retries, stale-lock recovery, and dead-letter visibility.
- Integrate **Resend API** (with Svix webhook verification tracking `sent`, `delivered`, `delayed`, `bounced`, `complained`) and **Telegram Bot API** (with `X-Telegram-Bot-Api-Secret-Token` webhook verification, `/start <token>` linking, and `retry_after` throttling).
- Respect provider limits: Resend 10 req/s & free quotas; Telegram ~1 msg/s private chat, 20 msg/min group, ~30 msg/s global free tier.

### FR-11: Business Reports & Analytics
- Operational Dashboard: Active Subscriptions, Expiring in 7 Days, Past Due Balance, Monthly Collected Revenue (base), Urgent Renewal Queue, Delivery Alerts, 6-month trend chart.
- Reports:
  1. Collected / Refunded / Net Revenue (Base Consolidated **and** Currency-Wise breakdown).
  2. Active Subscriptions & Normalized MRR (base currency snapshot).
  3. Upcoming Renewal Forecast (7 / 30 / 90 days).
  4. Churn, Cancellations & Expirations by period/product.
  5. Unpaid / Partial Sales Aging.
- CSV export for all tabular reports preserving currency codes and exact decimal formatting.

### FR-12: Activity Logs & Audit Trail
- Append-only `activity_logs` recording all security, RBAC, catalog, sale, subscription lifecycle, renewal, payment, refund, FX rate, and notification configuration mutations.
- Capture `organization_id`, `actor_user_id` (nullable for system/cron), `actor_type` (`user` / `system`), `action`, `entity_type`, `entity_id`, `metadata_json` (strictly excluding secrets/passwords/tokens), and `created_at`.
- Accessible to `owner` and `admin` (read-only; never editable or deletable via UI).

---

## 4. Non-Functional Requirements (NFRs)

- **Multi-Tenant Isolation:** Zero cross-tenant exposure. Every business table carries `organization_id NOT NULL`; every query scopes by server-verified active membership (`requireTenantContext()`). Client-supplied `organization_id` is never trusted as authorization evidence. PostgreSQL Row-Level Security (RLS) is planned for Phase 2 defense-in-depth using transaction-scoped `SET LOCAL app.current_org_id` over `neon-serverless` `Pool` (not active in Phase 1).
- **Financial Accuracy:** Zero floating-point math for money. Monetary quantities use `bigint` minor units across ISO 4217 exponents (`0`, `2`, `3`); FX conversions use pure scaled `BigInt` fixed-point arithmetic (`10^8` scale) with deterministic `HALF_UP` rounding. All multi-table financial mutations run inside interactive ACID transactions (`neon-serverless` `Pool`).
- **Scheduler Independence:** Vercel Cron Jobs (`crons` in `vercel.json`) is now a legacy Vercel feature superseded by **Vercel Schedules**. Phase 2 scheduled jobs (expiry monitoring, transactional outbox dispatching) must remain scheduler-independent domain services triggered via `CRON_SECRET`-verified HTTP adapters.
- **Security:** Timing-safe verification for `CRON_SECRET` and Telegram webhook header; Svix verification for Resend webhooks; Zod validation on every server boundary; HTML escaping on templates; secrets never logged or returned unmasked.
- **Reliability & Idempotency:** Repeated cron invocations or double-clicks produce zero duplicate periods, renewals, or notifications.
- **Performance:** Server Components + composite indexes leading with `organization_id` deliver fast paginated tables (<= 500ms warm DB queries for typical SMB tenant sizes up to 50k subscriptions).
- **Accessibility:** WCAG 2.1 AA baseline (4.5:1 contrast, text+color status badges, semantic tables, keyboard focus indicators, `tabular-nums` alignment).
- **Deployability:** Single Vercel project + Neon PostgreSQL database; zero Redis/external queues required in MVP.

---

## 5. Logical Database Model & Phase Ownership

*Phase 1 physical schema and table ownership partitioning are specified in [PHASE_1_DATABASE_DESIGN.md](docs/architecture/PHASE_1_DATABASE_DESIGN.md). Phase 1 consolidates `user`, `session`, `account`, `verification`, `organization`, `member`, and `invitation` onto Better Auth's native Drizzle tables (eliminating redundant custom `roles`, `permissions`, `role_permissions`, and `memberships` tables) and implements `exchange_rates` (with explicit `base_currency`/`quote_currency` direction) and `activity_logs`. Phase 2 business tables (`customers` through `notifications`) remain logical specifications below until Phase 2 begins.*

### 5.1 Entity Inventory & Key Constraints

| # | Entity | Tenant Scope | Key Columns & Purpose | Critical Constraints & Indexes |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `users` | Global (Better Auth) | `id`, `name`, `email`, `email_verified`, `image`, `created_at` | `UNIQUE (email)` |
| 2 | `organizations` | Root Tenant | `id`, `name`, `slug`, `base_currency` (CHAR 3), `base_currency_locked_at`, `timezone`, `late_renewal_anchor`, `created_at` | `UNIQUE (slug)` |
| 3 | `memberships` | Tenant-Scoped | `id`, `organization_id`, `user_id`, `role_id`, `role_key`, `status`, `created_at` | `UNIQUE (organization_id, user_id)`; idx `(user_id)` |
| 4 | `roles` | System / Org | `id`, `organization_id` (nullable for system roles), `key` (`owner`..`viewer`), `name`, `is_system` | `UNIQUE (organization_id, key)` (with null handling) |
| 5 | `permissions` *(+ `role_permissions`)* | System | `id`, `resource`, `action`, `description`; join table `role_permissions (role_id, permission_id)` | `UNIQUE (resource, action)`; `PK (role_id, permission_id)` |
| 6 | `customers` | Tenant-Scoped | `id`, `organization_id`, `display_name`, `email`, `phone`, `telegram_username`, `telegram_chat_id`, `telegram_link_token_hash`, `telegram_token_expires_at`, `telegram_opt_in`, `email_opt_in`, `notes`, `is_archived` | idx `(organization_id, email)`, `(organization_id, phone)`, `UNIQUE (organization_id, telegram_chat_id)` where not null |
| 7 | `products` | Tenant-Scoped | `id`, `organization_id`, `name`, `product_type`, `fulfillment_mode`, `upstream_provider_name`, `description`, `is_active` | idx `(organization_id, is_active)` |
| 8 | `plans` | Tenant-Scoped | `id`, `organization_id`, `product_id`, `name`, `billing_interval`, `interval_count`, `currency`, `price_minor` (`bigint`), `default_grace_period_days`, `default_renewal_mode`, `is_active` | FK `(product_id)` same org; idx `(organization_id, product_id, is_active)` |
| 9 | `sales` | Tenant-Scoped | `id`, `organization_id`, `customer_id`, `sale_number`, `sale_type` (`initial`/`renewal`), `status`, `currency`, `exchange_rate_to_base` (`numeric(18,8)`), `subtotal_minor`, `discount_minor`, `tax_minor`, `total_minor`, `total_base_minor`, `notes`, `created_by` | `UNIQUE (organization_id, sale_number)`; idx `(organization_id, status, created_at)` |
| 10 | `sale_items` | Tenant-Scoped | `id`, `organization_id`, `sale_id`, `plan_id`, `description_snapshot`, `quantity`, `unit_price_minor`, `discount_minor`, `line_total_minor`, `currency`, `exchange_rate_to_base`, `line_total_base_minor` | FK `(sale_id)`, `(plan_id)` same org; idx `(organization_id, sale_id)` |
| 11 | `subscriptions` | Tenant-Scoped | `id`, `organization_id`, `customer_id`, `plan_id`, `initial_sale_item_id`, `status`, `renewal_mode`, `currency`, `grace_period_days`, `current_period_start`, `current_period_end`, `grace_ends_at`, `billing_anchor_day`, `cancel_at_period_end`, `canceled_at`, `cancel_reason`, `paused_at`, `fulfillment_status`, `upstream_action_required` | idx `(organization_id, status, current_period_end)`, `(organization_id, customer_id)` |
| 12 | `subscription_periods` | Tenant-Scoped | `id`, `organization_id`, `subscription_id`, `sale_item_id`, `period_number`, `starts_at`, `ends_at`, `status`, `currency`, `price_minor`, `exchange_rate_to_base`, `price_base_minor`, `created_at` | `UNIQUE (subscription_id, period_number)`; idx `(organization_id, ends_at)` |
| 13 | `renewal_events` | Tenant-Scoped | `id`, `organization_id`, `subscription_id`, `target_period_number`, `renewal_sale_id`, `trigger_source` (`manual`/`automated_workflow`), `status`, `upstream_action_required`, `follow_up_note`, `next_follow_up_at`, `created_at`, `completed_at` | `UNIQUE (subscription_id, target_period_number)`; idx `(organization_id, status, next_follow_up_at)` |
| 14 | `payments` | Tenant-Scoped | `id`, `organization_id`, `sale_id`, `customer_id`, `renewal_event_id`, `payment_reference`, `payment_method`, `status`, `currency`, `amount_minor`, `settled_sale_currency_minor`, `exchange_rate_to_base`, `amount_base_minor`, `paid_at`, `notes`, `recorded_by` | idx `(organization_id, sale_id)`, `(organization_id, paid_at)`, partial unique `(organization_id, payment_reference)` if provided |
| 15 | `refunds` | Tenant-Scoped | `id`, `organization_id`, `payment_id`, `sale_id`, `refund_reference`, `currency`, `amount_minor`, `exchange_rate_to_base`, `amount_base_minor`, `reason`, `refunded_at`, `recorded_by` | Check `amount_minor > 0`; app/tx check `sum(refunds) <= payment.amount_minor`; idx `(organization_id, payment_id)` |
| 16 | `exchange_rates` | Tenant-Scoped (Append-Only) | `id`, `organization_id`, `from_currency`, `to_currency`, `rate` (`numeric(18,8)`), `source` (`manual`/`api_feed`), `effective_at`, `recorded_by`, `created_at` | `CHECK (rate > 0)`; idx `(organization_id, from_currency, to_currency, effective_at DESC)`. **Never updated/deleted.** |
| 17 | `notification_settings` | Tenant-Scoped | `id`, `organization_id`, `event_type`, `is_enabled`, `offset_days`, `email_enabled`, `telegram_enabled`, `subject_template`, `body_template`, `updated_at` | `UNIQUE (organization_id, event_type)` |
| 18 | `notifications` | Tenant-Scoped (Outbox) | `id`, `organization_id`, `customer_id`, `subscription_id`, `event_type`, `channel` (`email`/`telegram`), `recipient`, `idempotency_key`, `status`, `provider_message_id`, `attempts`, `max_attempts`, `next_retry_at`, `locked_at`, `last_error`, `sent_at`, `delivered_at`, `created_at` | `UNIQUE (idempotency_key)`; idx `(status, next_retry_at)`, `(organization_id, created_at DESC)` |
| 19 | `activity_logs` | Tenant-Scoped (Append-Only) | `id`, `organization_id`, `actor_user_id`, `actor_type`, `action`, `entity_type`, `entity_id`, `metadata_json`, `created_at` | idx `(organization_id, created_at DESC)`, `(organization_id, entity_type, entity_id)`. **Never updated/deleted.** |

### 5.2 Logical Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : joins
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    ROLES ||--o{ MEMBERSHIPS : assigns
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : defines

    ORGANIZATIONS ||--o{ CUSTOMERS : owns
    ORGANIZATIONS ||--o{ PRODUCTS : owns
    PRODUCTS ||--o{ PLANS : offers
    ORGANIZATIONS ||--o{ EXCHANGE_RATES : logs
    ORGANIZATIONS ||--o{ NOTIFICATION_SETTINGS : configures
    ORGANIZATIONS ||--o{ ACTIVITY_LOGS : records

    CUSTOMERS ||--o{ SALES : places
    SALES ||--|{ SALE_ITEMS : contains
    PLANS ||--o{ SALE_ITEMS : referenced_by

    CUSTOMERS ||--o{ SUBSCRIPTIONS : holds
    PLANS ||--o{ SUBSCRIPTIONS : subscribed_to
    SALE_ITEMS ||--o{ SUBSCRIPTIONS : initiates
    SUBSCRIPTIONS ||--|{ SUBSCRIPTION_PERIODS : tracks
    SUBSCRIPTIONS ||--o{ RENEWAL_EVENTS : schedules
    SALES ||--o{ RENEWAL_EVENTS : settles

    SALES ||--o{ PAYMENTS : receives
    PAYMENTS ||--o{ REFUNDS : reversed_by

    CUSTOMERS ||--o{ NOTIFICATIONS : receives
    SUBSCRIPTIONS ||--o{ NOTIFICATIONS : triggers
```

### 5.3 Tenant Isolation Rules for Database Design
- Every business table (items 3, 6–19, plus optional org-owned roles) carries `organization_id NOT NULL` referencing `organizations.id`.
- Composite indexes always lead with `organization_id` to guarantee tenant-scoped index scans.
- Cross-tenant foreign key integrity is enforced via composite unique keys `(organization_id, id)` and service-layer verification inside every repository write.
- Better Auth internal session/verification/account tables remain global auth plumbing scoped via `activeOrganizationId` inside the session.

---

## 6. MVP Scope Summary

Full MoSCoW breakdown is maintained in [MVP_SCOPE.md](docs/research/MVP_SCOPE.md):
- **Phase 1 (Foundation):** Next.js + Neon + Drizzle + Better Auth + Orgs + RBAC + FX Ledger + Activity Logs + Onboarding/Shell.
- **Phase 2 (Core MVP):** Customers + Catalog + Sales + Payments/Refunds + 7-State Subscriptions + Periods + Manual & Automated Renewal Engine + Resend & Telegram Outbox + Cron + Dashboard/Queue/Calendar + Reports + CSV.
- **Explicitly Deferred (Phase 3+):** Payment gateway auto-charging, upstream vendor API automation, customer self-service portal, custom dynamic RBAC builder, file proof uploads, proration engine, automated FX feed sync, BYO custom domains/bots, WhatsApp channel.

---

## 7. High-Level Acceptance Criteria

1. Independent organizations cannot read, mutate, or reference each other's records under any path.
2. All 5 RBAC roles enforce server-side access boundaries across all 11 resource groups.
3. All 14 business workflows documented in [BUSINESS_WORKFLOW_ANALYSIS.md](docs/research/BUSINESS_WORKFLOW_ANALYSIS.md) operate end-to-end with zero floating-point rounding drift.
4. Historical reports remain invariant after adding new `exchange_rates` rows.
5. Re-running scheduled jobs or repeating submissions produces zero duplicate periods, renewals, or notifications.
6. Both Resend Email and Telegram Bot API channels support configurable timings, webhook tracking, rate-limit handling, and failure retry visibility.
