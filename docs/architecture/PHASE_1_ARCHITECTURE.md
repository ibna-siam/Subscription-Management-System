# Phase 1 Technical Architecture

**Document Status:** Phase 1 — Final  
**Date:** 2027-01-01  
**Primary Specification:** [PRD.md](../../PRD.md)

---

## 1. Modular Monolith Overview

Phase 1 establishes a **Modular Monolith** inside a single Next.js (App Router) TypeScript codebase. Every business capability lives in a dedicated module under `src/modules/` with strict boundaries between:
- **Presentation (`src/app/`, `src/components/`)**: Server Components for initial tenant-verified data rendering, Client Components only where interactive form state, dialogs, or auth hooks are needed.
- **Application Services & Server Actions (`src/modules/*/service.ts`, `actions.ts`)**: Orchestrate request correlation IDs, authentication/tenant context verification, RBAC & anti-escalation checks, Zod input validation, domain rules, and audit logging.
- **Repositories (`src/modules/*/repository.ts`)**: Pure database data-access functions that **always require `organizationId`** for business records.
- **Infrastructure (`src/db/`, `src/lib/`)**: Neon + Drizzle dual-driver setup, environment variable validation, structured JSON logger, correlation ID propagation, error hierarchy, rate limiting, and Resend email boundary.

---

## 2. Directory Structure

```text
.
├── .env.example
├── drizzle/                        # Generated SQL migrations (local; unapplied to live Neon without approval)
├── drizzle.config.ts               # Drizzle Kit config using DATABASE_URL_UNPOOLED
├── docs/
│   ├── architecture/               # Phase 1 DB, Architecture, RBAC, ADRs, Security
│   ├── reports/                    # Phase 1 Completion Report
│   └── research/                   # Phase 0 research + Gap Analysis + REA Findings
├── src/
│   ├── app/
│   │   ├── (auth)/                 # Login, Register, Verify Email, Forgot Password, Reset Password
│   │   ├── (onboarding)/           # First-run / additional Organization Onboarding
│   │   ├── (workspace)/            # Protected Main Shell: Dashboard, Settings, Staff, Invitations, FX Rates, Activity Logs
│   │   ├── accept-invitation/[id]/ # Authenticated invitation review & acceptance flow
│   │   ├── access-denied/          # Dedicated 403 Access Denied screen
│   │   ├── api/
│   │   │   ├── auth/[...all]/      # Better Auth HTTP handler
│   │   │   └── health/             # Safe readiness & config status endpoint (no secrets)
│   │   ├── error.tsx               # Route-segment error boundary with correlation ID
│   │   ├── global-error.tsx        # Root fallback error boundary
│   │   ├── loading.tsx             # Skeleton loading boundary
│   │   └── not-found.tsx           # 404 Not Found page
│   ├── components/
│   │   ├── layout/                 # AppShell, Sidebar, TopBar, OrganizationSwitcher
│   │   └── ui/                     # Accessible, unslopped design-system primitives
│   ├── db/
│   │   ├── client.ts               # Lazy dual-driver manager (neon-http + neon-serverless Pool + test injection)
│   │   └── schema/
│   │       ├── auth.ts             # Better Auth core + organization plugin tables
│   │       ├── exchange-rates.ts   # Append-only exchange_rates table
│   │       ├── activity-logs.ts    # Append-only activity_logs table
│   │       └── index.ts            # Unified schema export
│   ├── lib/
│   │   ├── api-response.ts         # Standardized ActionResult / API response envelope
│   │   ├── correlation.ts          # Correlation/request ID generator & header extractor
│   │   ├── email.ts                # Resend email boundary with safe missing-config fallback warning
│   │   ├── env.ts                  # Zod server environment validator (zero secret leakage to client)
│   │   ├── errors.ts               # AppError hierarchy (Validation, Unauthorized, Forbidden, NotFound, Conflict, RateLimit)
│   │   ├── logger.ts               # Structured JSON logger with recursive secret redaction
│   │   ├── rate-limit.ts           # Lightweight in-memory sliding-window guard for sensitive endpoints
│   │   └── timezones.ts            # Validated IANA timezone catalog & helpers
│   └── modules/
│       ├── activity-logs/          # Redaction, append-only writer, filtered paginated query service
│       ├── auth/                   # Better Auth server instance, client instance, session guards
│       ├── currency/               # ISO 4217 metadata, BigInt minor-unit parser/formatter, scaled BigInt FX converter
│       ├── exchange-rates/         # Append-only FX ledger repository, validation, effective-rate lookup
│       ├── organizations/          # Tenant context resolver, onboarding, org settings, base-currency lock policy, org switching
│       └── rbac/                   # 5-role createAccessControl statements, hierarchy checks, anti-escalation rules, staff service
└── tests/
    ├── helpers/                    # Isolated PGlite real-Postgres Drizzle test harness
    ├── unit/                       # Env, errors, logger redaction, currency exponents, FX BigInt math, RBAC matrix
    └── integration/                # Auth flows, org creation/switching, invitations, tenant isolation/IDOR, FX ledger, audit logs
```

---

## 3. Dual-Driver Neon + Drizzle Lifecycle

1. **Stateless Queries (`db` via `drizzle-orm/neon-http`):**
   - Uses `neon(env.DATABASE_URL)`.
   - Zero persistent TCP/WebSocket connections—ideal for Next.js Server Components, single-table inserts (`activity_logs`, `exchange_rates`), and Better Auth standard lookups.
2. **Interactive ACID Transactions (`withTransaction` via `drizzle-orm/neon-serverless`):**
   - Uses a singleton `Pool({ connectionString: env.DATABASE_URL })` cached safely on `globalThis` in development to prevent HMR connection leaks.
   - Configures `neonConfig.webSocketConstructor = ws` when running in Node.js environments where needed.
   - Wraps multi-step state mutations (e.g., organization onboarding + initial audit record, member role update + last-owner verification + audit record, exchange rate insertion + audit record) inside `poolDb.transaction(async (tx) => ...)`.
3. **Migrations (`drizzle.config.ts`):**
   - Explicitly reads `DATABASE_URL_UNPOOLED` so DDL statements bypass PgBouncer transaction pooling safely.
4. **Lazy Initialization for Build & Test Safety:**
   - Next.js static build analysis imports route modules before runtime traffic exists. Database clients initialize lazily on first query and accept deterministic PGlite Postgres injection during integration test execution.

---

## 4. Email Delivery Boundary (`src/lib/email.ts`)

- Wraps **Resend** (`RESEND_API_KEY` + `EMAIL_FROM`) behind a single `sendTransactionalEmail()` boundary used exclusively for:
  1. Email Verification (`sendVerificationEmail`)
  2. Password Reset (`sendResetPassword`)
  3. Organization Staff Invitations (`sendInvitationEmail`)
- **Fail-Safe Behavior (No Pretend Delivery):**
  - When `RESEND_API_KEY` or `EMAIL_FROM` is omitted, the email boundary **never claims the email was delivered**.
  - Instead, it emits a structured `WARN` log (`code: "EMAIL_PROVIDER_NOT_CONFIGURED"`, correlation ID, recipient domain, email category—**never** logging raw verification/reset/invitation tokens!) and returns `{ delivered: false, reason: "EMAIL_NOT_CONFIGURED" }` so the UI can display an honest, structured configuration warning banner to the operator.
