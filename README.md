# Subscription Ledger

A multi-tenant SaaS operations platform for businesses that sell, manage, and renew recurring subscriptions—digital tools, software licenses, shared seat pools, and physical membership boxes—all from one clean workspace.

Instead of juggling spreadsheets, vendor notes, and manual renewal math, **Subscription Ledger** keeps customers, sales, multi-currency payments, immutable subscription periods, digital accounts, physical stock, supplier procurement, and operating finances connected and auditable.

---

## Key Features

### Multi-Tenant Workspaces & Role-Based Access
- **Organizations & Switcher:** Create or switch between isolated business workspaces with configurable base currency and IANA timezone.
- **5 Built-In Roles:** `owner`, `admin`, `manager`, `staff`, and `viewer` powered by Better Auth `createAccessControl`, enforced server-side on every read and mutation.
- **Staff & Invitations:** Invite team members with expiring tokens and view the live RBAC permission matrix at `/staff/roles`.
- **Immutable Audit Trail:** Every critical operation—sales, payments, refunds, plan changes, credential reveals, and role updates—is logged in append-only `activity_logs`.

### Subscriptions, Sales & Exact Multi-Currency Money
- **7-State Lifecycle:** `draft`, `pending_payment`, `active`, `past_due`, `expired`, `paused`, and `canceled` (`Expiring Soon` is computed dynamically).
- **Flexible Renewal Engine:** Supports early, on-time, past-due, and expired renewals—including switching to a replacement plan (e.g., Monthly → Quarterly) while preserving historical billing periods immutably.
- **Partial Payments & Refunds:** Track full or partial payments (`cash`, `bank_transfer`, `mfs`, `card`, `other`), idempotency keys, over-refund protection, and immutable sale snapshots.
- **Zero Floating-Point Money Math:** All amounts are stored as `bigint` minor units (ISO 4217 exponents `0`/`2`/`3`), with `numeric(18, 8)` FX rates, append-only `exchange_rates`, and organization `base_currency` locking after the first posted financial transaction.

### Digital Resources, Physical Inventory & Procurement
- **Digital Account Pools:** Track shared accounts, seat capacity, allocation history, and release confirmations.
- **AES-256-GCM Credential Vault:** Account credentials are encrypted at rest; reveals require `owner`/`admin` permission and are written to the audit log.
- **Physical Stock & Movements:** Manage stock levels, low-stock alerts, and transactional `receive`, `issue`, `return`, and positive/negative `adjust` movements.
- **Suppliers & Purchase Orders:** Record POs, partial receiving into physical stock or digital accounts (with product-type validation), and separate supplier payment ledgers.

### Finance, Analytics & Admin-Only Alerts
- **Finance & Accounting Workspace (`/finance`):** Cash, bank, and MFS accounts, internal transfers (zero P&L effect), operating expenses, void reversals, and honest `COGS pending` disclosure. *(Requires migration `drizzle/0005_slow_the_initiative.sql` applied to your database.)*
- **Reconciled Reports & CSV Exports:** Currency-separated summaries distinguishing pre-discount gross sales, discounts, sales after discounts, collected cash, refunds, net collected cash, receivables, payables, and operational cash margin.
- **Admin-Only Notifications & BYOK Integrations:** Automated alerts route strictly to configured internal staff/admin destinations (`staffAlertEmail` / `staffTelegramChatId`) using per-organization encrypted Resend and Telegram credentials (`/settings/integrations`). Automated customer messaging is intentionally disabled.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict) |
| Styling | Tailwind CSS v4, Lucide Icons, `Plus Jakarta Sans` |
| Database | Neon PostgreSQL (`neon-http` + WebSocket `Pool` for ACID transactions) |
| ORM & Migrations | Drizzle ORM & Drizzle Kit |
| Auth & Multi-Tenancy | Better Auth + Organization Plugin + RBAC |
| Security | PostgreSQL RLS (`app_tenant_user`), AES-256-GCM vault, Svix & Telegram webhook verification |
| Validation & Testing | Zod v4, Vitest, PGlite (in-memory real PostgreSQL) |
| Email & Messaging | Resend API & Telegram Bot API |

---

## Quick Start (Local Development)

### 1. Prerequisites
- **Node.js** `20+` (LTS recommended) and **npm**
- A **PostgreSQL** / **Neon** database (pooled + unpooled connection strings)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy the template and fill in your local values (never commit `.env.local`):

```bash
cp .env.example .env.local
```

On Windows PowerShell:
```powershell
Copy-Item .env.example .env.local
```

Required variables:

| Variable | Purpose |
| :--- | :--- |
| `DATABASE_URL` | Pooled PostgreSQL connection string (runtime queries) |
| `DATABASE_URL_UNPOOLED` | Direct unpooled PostgreSQL URL (used by `drizzle-kit`) |
| `BETTER_AUTH_SECRET` | Cryptographic signing secret (min. 32 high-entropy chars) |
| `BETTER_AUTH_URL` | Auth origin URL (e.g., `http://localhost:3000`) |
| `APPLICATION_URL` | Public app URL for verification, reset, and invite links |

Optional variables:

| Variable | Purpose |
| :--- | :--- |
| `RESOURCE_ENCRYPTION_KEY` | 32-byte key (base64 or 64-char hex) for AES-256-GCM vault & BYOK keys |
| `CRON_SECRET` | Bearer secret (min. 16 chars) protecting `/api/jobs/*` endpoints |
| `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET` | Auth/invitation emails and Resend Svix webhook verification |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Telegram bot linking and webhook secret verification |
| `DEV_PREVIEW_MODE` | Set `true` locally to view the synthetic `/preview` route (`404` in production) |

### 4. Start the Dev Server
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to register your account and create your first organization workspace.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production bundle with Turbopack |
| `npm run start` | Run the compiled production server |
| `npm run typecheck` | Run strict TypeScript type-checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint across the repository |
| `npm run test` | Run all Vitest unit and PGlite PostgreSQL integration tests |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run db:generate` | Generate a new Drizzle SQL migration from schema changes |
| `npm run db:check` | Validate Drizzle schema and migration journal integrity |

> **Windows tip:** If running in PowerShell with strict execution policies, use `npm.cmd` instead of `npm`.

---

## Project Structure

```text
src/
├── app/
│   ├── (auth)/          # Login, register, verify email, password reset
│   ├── (onboarding)/    # Workspace creation & selection
│   ├── (workspace)/     # Dashboard, customers, catalog, sales, renewals,
│   │                    # resources, inventory, procurement, finance, reports, settings
│   └── api/             # Better Auth, health, cron jobs, CSV exports, webhooks
├── components/          # Shared layout shell & UI primitives
├── db/                  # Dual Neon Drizzle client & schema definitions
├── lib/                 # Env validation, logger, redaction, vault, cron auth, errors
└── modules/             # Domain services, repositories & Server Actions
drizzle/                 # Generated SQL migrations & manual RLS policies
tests/                   # Unit & real-PostgreSQL (PGlite) integration tests
```

---

## Scheduled Jobs & Webhooks

- **`POST /api/jobs/expiry-monitor`** — Marks overdue/expired subscriptions and queues internal admin alerts. Requires `Authorization: Bearer $CRON_SECRET`.
- **`POST /api/jobs/notification-dispatcher`** — Claims due outbox alerts (`FOR UPDATE SKIP LOCKED`) and sends via per-organization BYOK Resend/Telegram credentials. Requires `Authorization: Bearer $CRON_SECRET`.
- **`POST /api/webhooks/resend`** — Updates delivery status after verifying Svix HMAC signatures.
- **`POST /api/webhooks/telegram`** — Handles customer chat-link tokens after verifying `x-telegram-bot-api-secret-token`.
- **`GET /api/health`** — Returns non-secret readiness flags (safe for uptime monitoring).

See [`vercel.json.example`](vercel.json.example) for a sample scheduler configuration.

---

## Security Highlights

- Tenant isolation enforced in every server-side query via verified Better Auth session context, backed by PostgreSQL Row-Level Security (`drizzle/manual/0002_rls_tenant_isolation.sql`).
- Secrets and credentials are never returned to client bundles, never logged (recursive redaction in `src/lib/logger.ts`), and encrypted at rest with AES-256-GCM.
- Non-domain server errors are masked with safe correlation IDs—raw SQL errors and stack traces are never exposed to users.
- Security response headers (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`) are enabled in `next.config.ts`.

---

## Deployment

This project is designed for **Vercel** + **Neon PostgreSQL**:
1. Apply database migrations (`drizzle/*.sql` and RLS policies) to your Neon database before deploying.
2. Configure the required server environment variables in Vercel (including `RESEND_API_KEY` and `EMAIL_FROM` if `requireEmailVerification` is enabled for new owner registration).
3. Deploy the Next.js production build and verify `/api/health`.
