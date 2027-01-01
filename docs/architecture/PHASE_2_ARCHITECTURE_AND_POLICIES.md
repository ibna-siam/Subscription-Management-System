# Phase 2 Architecture Decisions & Policy Specifications

**Document Status:** Phase 2 — Final  
**Date:** 2027-01-01

---

## ADR-006: Decoupled Renewal Date Anchor Policy (`src/modules/subscriptions/renewal-policy.ts`)
- **Decision:** Isolate all period boundary calculations inside a pure, tested policy module supporting:
  1. **Early / on-time renewal (`active`):** Stacks onto `current_period_end` (zero lost days).
  2. **Late renewal within grace period (`past_due`):** Configurable policy parameter `lateRenewalAnchorPolicy` — **recommended default is `previous_period_end`** (preserves continuous billing cadence with no free gap); alternative `payment_date` resets the term from restored access.
  3. **Reactivation after grace period (`expired`):** Always restarts from `paid_at`.
  4. **Month-end & leap-year clamping:** `billing_anchor_day` preserves end-of-month rhythm (e.g., Jan 31 -> Feb 28 / Feb 29 -> Mar 31).
- **Unresolved Business Decision:** Confirm organization-wide default `lateRenewalAnchorPolicy` before Phase 3 pilot onboarding (currently defaults to `previous_period_end` inside the policy module).

## ADR-007: Internal Renewal Workflow vs. Upstream Vendor Provisioning
- **Decision:** Never assume external vendors (ChatGPT, Netflix, Adobe, Gemini, etc.) provide automated renewal APIs. Subscriptions track `fulfillment_status` and `upstream_action_required` independently of commercial payment status, displaying an explicit manual-action banner on affected subscriptions.

## ADR-008: PostgreSQL Transactional Outbox (Zero Redis/BullMQ)
- **Decision:** Enqueue notifications inside the same `withTransaction()` ACID boundary as financial/subscription state mutations using `UNIQUE (idempotency_key)` (`ON CONFLICT DO NOTHING`). Claim rows atomically with `FOR UPDATE SKIP LOCKED`, 120-second `lease_expires_at` reclamation, exponential backoff + jitter (`1m`, `5m`, `15m`, `1h`, `6h`), `429 Retry-After` honoring, and `dead_letter` status after `max_attempts` (5).

## ADR-009: Scheduler-Independent Job HTTP Endpoints
- **Decision:** Implement pure domain runners (`runExpiryMonitorJob`, `runNotificationDispatcherJob`) exposed via thin `CRON_SECRET`-protected Route Handlers accepting both `POST` (Vercel Schedules / QStash / external runners) and `GET` (legacy HTTP schedulers). **Manual hosting setup:** configure Vercel Schedules (or preferred HTTP scheduler) to `POST` `/api/jobs/expiry-monitor` (daily or hourly) and `/api/jobs/notification-dispatcher` (every 5–15 min) with `Authorization: Bearer <CRON_SECRET>`.

## ADR-010: Isolated Development-Only Design Preview (`/preview`)
- **Decision:** Because `.env.local` and live Neon credentials are not yet configured, provide `/preview` rendering clearly labeled synthetic sample data strictly when `process.env.NODE_ENV !== "production"` (returns HTTP `404` in production). Zero DB reads/writes, zero production fallback.

## Notification & Security Controls
- **Resend Webhooks (`/api/webhooks/resend`):** Verified via HMAC-SHA256 Svix headers (`svix-id`, `svix-timestamp`, `svix-signature`) with 5-minute replay tolerance and timing-safe comparison. Maps `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`.
- **Telegram Webhooks (`/api/webhooks/telegram`):** Verified via timing-safe `X-Telegram-Bot-Api-Secret-Token`. Linking uses single-use 48-hour SHA-256 hashed `/start <token>` deep links; raw tokens are never logged. `sendMessage` truncates at 4,096 chars and never leaks bot tokens in error messages.
- **CSV Export (`/api/reports/export`):** Authenticated + RBAC `reports: ["export"]` + spreadsheet formula-injection neutralization (`=`, `+`, `-`, `@` prefixed with `'`).
- **RBAC:** Reuses Phase 1's static 5-role `createAccessControl` matrix verbatim (`customers`, `products`, `sales`, `subscriptions`, `renewals`, `payments`, `reports`, `settings`, `activity_logs`) — zero duplicate role tables added.
