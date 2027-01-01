# Risk Register & Unresolved Questions

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

---

## 1. Risk Scoring Matrix

- **Likelihood / Impact Scale:** `Low (1)`, `Medium (2)`, `High (3)`, `Critical (4)`
- **Severity:** `Low` (1–3), `Medium` (4–6), `High` (8–9), `Critical` (12–16)

---

## 2. Active Risks

### 2.1 Security & Multi-Tenant Isolation

| ID | Risk | Likelihood | Impact | Severity | Mitigation Strategy | Owner |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **R-SEC-01** | **Cross-tenant data leak** via missing `organization_id` filter in a query or forged foreign key (`customer_id`/`plan_id` from another org). | Medium (2) | Critical (4) | **High (8)** | Central `requireTenantContext()` helper; mandatory `orgId` param in all repository methods; org-scoped FK validation on every write; automated negative cross-tenant integration tests; Phase 2 PostgreSQL RLS backstop (`app.current_org_id`). | Tech Lead |
| **R-SEC-02** | **Broken RBAC / privilege escalation** (e.g., `staff` issuing refunds or altering org settings via direct Server Action call). | Medium (2) | High (3) | **Medium (6)** | Enforce Better Auth `hasPermission()` on every server mutation/route handler (never UI-only hiding); deny-by-default authorization helpers; audit all role changes. | Tech Lead |
| **R-SEC-03** | **Webhook spoofing** on `/api/webhooks/resend` or `/api/webhooks/telegram`. | Medium (2) | High (3) | **Medium (6)** | Verify Resend webhook signatures (Svix headers) and Telegram `X-Telegram-Bot-Api-Secret-Token` with timing-safe comparison; reject unsigned requests with `401`. | Backend Lead |
| **R-SEC-04** | **Unauthorized cron invocation** draining quotas or triggering premature expirations. | Low (1) | High (3) | **Low (3)** | Require `Authorization: Bearer <CRON_SECRET>` using timing-safe compare on all `/api/cron/*` routes; return `401` on mismatch. | DevOps / Lead |
| **R-SEC-05** | **Sensitive upstream credentials leaked** in notes, emails, Telegram messages, or `activity_logs`. | Medium (2) | High (3) | **Medium (6)** | Explicitly prohibit storing upstream passwords/card numbers in MVP notes/notifications; mask tokens in UI; add warning copy on free-text fields; defer encrypted credential vault to Phase 3. | Product / Lead |

### 2.2 Financial & Multi-Currency Accuracy

| ID | Risk | Likelihood | Impact | Severity | Mitigation Strategy | Owner |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **R-FIN-01** | **Floating-point rounding drift** causing off-by-one-cent discrepancies in totals, partial payments, or refunds. | Medium (2) | High (3) | **Medium (6)** | Store all money strictly as `bigint` minor units (respecting ISO 4217 exponents 0, 2, 3); store FX rates as `numeric(18, 8)`; centralize deterministic half-up conversion helpers with unit tests. | Backend Lead |
| **R-FIN-02** | **Historical report corruption** from overwriting exchange rates or changing org `base_currency`. | Low (1) | Critical (4) | **Medium (4)** | Make `exchange_rates` strictly append-only; snapshot FX rate + `*_base_minor` on every financial row; hard-lock `organizations.base_currency` after the first financial transaction. | Backend Lead |
| **R-FIN-03** | **Duplicate renewal / double payment recording** from retries, double-clicks, or concurrent cron runs. | High (3) | High (3) | **High (9)** | Enforce `UNIQUE (subscription_id, period_number)`, `UNIQUE (subscription_id, target_period_number)`, `UNIQUE (idempotency_key)` on outbox; run state transitions in ACID transactions (`neon-serverless` `Pool`); disable submit buttons in-flight. | Backend Lead |
| **R-FIN-04** | **Cross-currency payment mismatch** (e.g., sale in USD, customer pays in BDT). | High (3) | Medium (2) | **Medium (6)** | Explicitly capture both received amount/currency and `settled_sale_currency_minor` credited to the sale plus base FX snapshot; disallow silent assumptions. | Product / Lead |

### 2.3 Technical & Infrastructure

| ID | Risk | Likelihood | Impact | Severity | Mitigation Strategy | Owner |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **R-TECH-01** | **Vercel Hobby cron limitation** (max 2 jobs, once daily UTC only) limits precise per-timezone reminder delivery hours. | High (3) | Medium (2) | **Medium (6)** | Architect cron endpoints as stateless HTTP handlers so upgrading to Vercel Pro (or plugging in an external HTTP scheduler) enables hourly runs with zero code changes; send transactional events immediately on mutation. | DevOps / Lead |
| **R-TECH-02** | **Neon HTTP driver missing interactive transactions**, causing partial writes on payment+activation+period flows. | Medium (2) | High (3) | **Medium (6)** | Establish strict dual-driver policy: `neon-http` for reads/single writes, `neon-serverless` `Pool` exclusively for multi-table ACID transactions; enforce via module helper conventions. | Tech Lead |
| **R-TECH-03** | **Neon scale-to-zero cold start latency** (~300–500ms after idle) affecting first click or webhook response. | Medium (2) | Low (1) | **Low (2)** | Acceptable for SMB SaaS ops; keep webhook handlers lightweight and return `200` promptly; monitor cold starts in production before paying for always-on compute. | DevOps / Lead |
| **R-TECH-04** | **Timezone / month-end date calculation bugs** (e.g., Jan 31 + 1 month skipping Feb, or reminders firing a day early/late). | High (3) | Medium (2) | **Medium (6)** | Store UTC `timestamptz`, evaluate reminder buckets in org's IANA timezone, clamp month-end dates deterministically, and cover DST/leap-year/month-end cases with automated unit tests. | Backend Lead |

### 2.4 Integration & Deliverability

| ID | Risk | Likelihood | Impact | Severity | Mitigation Strategy | Owner |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **R-INT-01** | **Resend daily/monthly quota exhaustion** (`429` quota errors are NOT auto-retried by Resend). | Medium (2) | High (3) | **Medium (6)** | Monitor quota responses in dispatcher, alert platform admin on `daily_quota_exceeded` / `monthly_quota_exceeded`, queue rows cleanly for delayed retry after reset/upgrade, and upgrade plan ahead of pilot volume. | DevOps / Ops |
| **R-INT-02** | **Email deliverability degradation** (spam folder / hard bounces / complaints damaging shared sending domain). | Medium (2) | High (3) | **Medium (6)** | Verify SPF/DKIM/DMARC before launch; stop retrying hard bounces immediately; suppress future reminders on `email.complained`; use org-specific `Reply-To` and clear unsubscribe/contact cues. | Ops / Lead |
| **R-INT-03** | **Telegram flood limits / blocked bots** (`429 retry_after`, `403 Forbidden`). | Medium (2) | Medium (2) | **Medium (4)** | Pace dispatcher (<= 1 msg/sec per chat, <= 20/min group, <= 30/sec global); honor `parameters.retry_after`; immediately mark `403` blocked chats as disconnected without retry. | Backend Lead |
| **R-INT-04** | **Low Telegram adoption if linking feels confusing** (bots cannot DM users by `@username` without `/start`). | Medium (2) | Medium (2) | **Medium (4)** | Generate one-click `https://t.me/<Bot>?start=<token>` deep link with copy button and clear 1-line instruction in customer drawer; always retain Email fallback. | Product / UX |

### 2.5 Operational, Legal & Product Scope

| ID | Risk | Likelihood | Impact | Severity | Mitigation Strategy | Owner |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **R-OPS-01** | **Third-party reseller ToS / compliance risk** (certain AI/entertainment providers prohibit account reselling/sharing). | Medium (2) | High (3) | **Medium (6)** | Position platform strictly as neutral subscription record-keeping & reminder SaaS (like a CRM/ledger); never automate scraping, credential sharing, or ToS circumvention; include clear merchant responsibility terms in SaaS ToS. | Legal / Founder |
| **R-PROD-01** | **Scope creep into payment gateway orchestration or ERP/accounting** delaying MVP launch. | High (3) | High (3) | **High (9)** | Enforce [MVP_SCOPE.md](MVP_SCOPE.md) strictly; require explicit phase-gate sign-off before adding gateway auto-charging, customer portals, or proration engines. | Product Owner |

---

## 3. Unresolved Questions Requiring Stakeholder Sign-Off (Before Phase 1)

1. **Product Branding & Domain:** What is the working SaaS product name, sending domain for Resend (`noreply@...`), and Telegram bot handle (`@YourBot`)?
2. **Default Grace-Period Renewal Anchor Policy:** When a customer pays during `past_due` (grace period), should the org default be `previous_period_end` (preserve billing continuity) or `payment_date` (reset clock from restored access)? *(Current assumption: configurable per org, defaulting to `previous_period_end`.)*
3. **Resend & Telegram Tenancy Model at Launch:** Confirm whether MVP launches with **platform-managed shared Resend domain + shared Telegram bot** (recommended for fast onboarding) or requires per-org BYO keys from Day 1.
4. **Hosting Plan Target:** Will production launch on **Vercel Pro** (enabling hourly/15-min cron dispatches) or start on **Vercel Hobby** (requiring 1 daily combined cron job or an external free HTTP scheduler)?
5. **Authentication Methods:** Confirm whether Better Auth starts with **email/password + email verification** only in Phase 1, or also includes Google OAuth.
6. **Target Initial Currencies:** Confirm the priority list of ISO 4217 currencies (e.g., `USD`, `BDT`, `EUR`, `GBP`, `INR`, `AED`, `JPY`, `KWD`) to seed formatting tests and dropdown defaults.
7. **Commercial SaaS Monetization (Meta-Level):** How will the platform itself charge tenant organizations in the future (free beta vs. per-org tiered plan)? *(Out of MVP code scope, but helpful for Phase 3 planning.)*
