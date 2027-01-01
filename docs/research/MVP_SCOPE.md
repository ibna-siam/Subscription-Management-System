# MVP Scope & Phased Delivery Plan

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

---

## 1. Scoping Philosophy

Deliver a rock-solid, **financially accurate, tenant-isolated operational core** first—solving real daily workflows for subscription resellers and recurring businesses—before layering optional third-party payment gateways, customer self-service portals, or enterprise billing features.

Every MVP feature is categorized using **MoSCoW** (`Must`, `Should`, `Could`, `Won't` in MVP) and mapped to clear phases.

---

## 2. Phase Breakdown

### Phase 0 — Research, Discovery & Architecture Specification *(Current — Completed)*
- Competitor analysis, business workflows, renewal engine rules, integration research, UI/UX guidelines, technical feasibility, logical DB model, risk register, and authoritative PRD.
- **Code/DB changes:** Zero.

### Phase 1 — Platform Foundation & Tenant Core *(Recommended Next Phase)*
- **Must Have:**
  - Next.js App Router + TypeScript + Tailwind CSS project scaffold & design tokens.
  - Neon PostgreSQL + Drizzle ORM setup (`neon-http` + `neon-serverless` `Pool` + `drizzle-kit` unpooled config).
  - Better Auth integration + Organization plugin + `createAccessControl` (5 roles: `owner`, `admin`, `manager`, `staff`, `viewer`).
  - Core DB schema & migrations: `users`, `organizations`, `memberships`, `roles`, `permissions`, `role_permissions`, `exchange_rates`, `activity_logs`.
  - Onboarding flow (register -> create org -> choose `base_currency` + timezone -> land on dashboard shell).
  - Organization switcher, staff invitations, RBAC management UI, and append-only `activity_logs` viewer.
  - Base currency lock guardrails & ISO 4217 minor-unit math utilities.

### Phase 2 — Core Subscription, Sales, Payments & Renewal MVP
- **Must Have:**
  - `customers` CRUD + duplicate warnings + Telegram `/start <token>` chat-linking flow.
  - `products` and `plans` catalog CRUD + soft-archive protection.
  - `sales` and `sale_items` creation with immutable FX snapshot capture.
  - `payments` and `refunds` ledger (append-only, partial payment support, multi-currency snapshot handling, transactional integrity).
  - `subscriptions` 7-state lifecycle machine (`draft`, `pending_payment`, `active`, `past_due`, `expired`, `paused`, `canceled`) + dynamic `Expiring Soon` query + immutable `subscription_periods`.
  - `renewal_events` engine supporting both **Manual Renewal** and **Automated Renewal Workflow** modes (explicitly separated from upstream provider APIs).
  - `notification_settings` (8 configurable events) + `notifications` outbox + Resend Email adapter + Telegram Bot API adapter + webhook handlers (`/api/webhooks/resend`, `/api/webhooks/telegram`) + retry/backoff + Notification Center delivery log.
  - `CRON_SECRET`-authenticated `/api/cron/expiry-monitor` & dispatcher job.
  - Operational Dashboard, Renewal Queue & Calendar toggle, Core Reports (Base Consolidated + Currency-Wise + Active/MRR + Forecast + Churn + Aging) + CSV export.
- **Should Have (Late Phase 2 / Fast Follow):**
  - Bulk reminder sending from Renewal Queue with confirmation summary.
  - CSV customer import with column mapping & validation preview.
  - PostgreSQL Row-Level Security (RLS) backstop policies (`app.current_org_id`).
  - Automated end-to-end tests covering cross-tenant isolation and double-renewal idempotency.

### Phase 3 — Post-MVP & Scale Enhancements *(Deferred)*
- **Could Have:**
  - Direct payment gateway checkout links & auto-reconciliation webhooks (Stripe, PayPal, regional wallets like bKash/SSLCommerz/Razorpay).
  - Read-only Customer Self-Service Portal (view active subscriptions, expiry dates, payment receipts).
  - Automated FX rate feed sync (scheduled read-only insert into append-only `exchange_rates`).
  - Per-org custom Resend verified domain / custom BYO Telegram bot token (white-label).
  - Custom dynamic RBAC role builder (Better Auth `dynamicAccessControl`).
  - File/receipt proof attachment storage (Cloudflare R2 / S3).
  - Automated mid-cycle plan upgrade/downgrade proration.
  - Encrypted license key / seat credential vault (with strict security review).
  - WhatsApp Business API notification channel.

---

## 3. Explicit Out-of-Scope Boundaries ("Won't Have" in MVP)

To protect schedule, security, and maintainability, the following are **explicitly excluded** from MVP:
1. **No automatic credit card / gateway auto-charging** (MVP is payment-agnostic manual/offline ledger first).
2. **No third-party upstream provider API auto-renewal or scraping** (e.g., OpenAI, Netflix, Adobe, Microsoft accounts).
3. **No Redis, BullMQ, Kafka, or separate microservice backend.**
4. **No ASC 606 / IFRS 15 enterprise revenue recognition or double-entry general ledger.**
5. **No metered / usage-based event billing engine.**
6. **No in-place currency swapping on active subscriptions** (cancel & recreate instead).
7. **No multi-language (i18n) UI localization in MVP** (English UI; supports arbitrary UTF-8 customer/product names and multi-currency formatting).
8. **No mobile native app** (responsive web app covers mobile triage).
9. **No public unauthenticated customer portal** (staff-operated SaaS first).

---

## 4. MVP Definition of Done (Exit Criteria)

MVP (end of Phase 2) is ready for real pilot organizations when:
1. At least 2 independent test organizations operate simultaneously with **zero** cross-tenant data leakage verified via automated negative tests.
2. Every RBAC role (`owner`, `admin`, `manager`, `staff`, `viewer`) is enforced server-side on every mutation and sensitive read.
3. Full workflow passes end-to-end: Org setup -> Customer -> Product/Plan -> Sale (multi-currency) -> Partial/Full Payment -> Activation -> Expiry Monitor -> Email + Telegram Reminders -> Renewal Confirmation -> New Period Creation -> Refund/Cancel.
4. Historical financial reports remain 100% unchanged after inserting new `exchange_rates` rows.
5. Re-running expiry cron or double-clicking payment/renewal triggers zero duplicate `subscription_periods`, zero duplicate `renewal_events`, and zero duplicate `notifications`.
6. Resend webhook status updates and Telegram `/start <token>` linking work reliably in staging/production with secret verification enabled.
7. Vercel production deployment runs cleanly with `CRON_SECRET` protected jobs and Neon pooled/unpooled migration discipline.
