# Project Context

**Project:** Subscription Management System (Multi-Tenant SaaS)  
**Current Phase:** Phase 8 Complete (BYOK Integrations, Provider Resolution & Demo Environment) — `staging` Migrated (30 Tables / 23 RLS); `main` Awaiting Approval for `0004`  
**Last Updated:** 2027-01-01  
**Primary Specification:** [PRD.md](PRD.md) *(this file complements and never replaces `PRD.md`)*

---

## 1. Purpose of This Document

Quick-reference orientation guide for developers, architects, and AI agents working on this repository. Whenever a requirement detail is needed, treat [PRD.md](PRD.md) as the single authoritative source of truth.

---

## 2. Core Technical Stack & Architecture

- **Architecture Pattern:** Modular Monolith (single Next.js App Router codebase; **no** Redis, BullMQ, Kafka, or microservices in MVP).
- **Framework & UI:** Next.js (App Router), TypeScript (strict), Tailwind CSS.
- **Database:** Neon PostgreSQL (runtime pooled `DATABASE_URL`; migrations unpooled `DATABASE_URL_UNPOOLED`).
- **ORM:** Drizzle ORM with `@neondatabase/serverless`:
  - `neon-http` for stateless reads / single writes.
  - `neon-serverless` (`Pool` over WebSocket) for interactive multi-step ACID transactions.
- **Auth & Multi-Tenancy:** Better Auth + Organization plugin (`user`, `session`, `account`, `verification`, `organization` extended via `additionalFields`, `member`, `invitation`) + static `createAccessControl` (5 roles: `owner`, `admin`, `manager`, `staff`, `viewer`). No duplicate custom org/membership/role tables.
- **Notifications:** Phase 1 uses Resend boundary (`src/lib/email.ts`) for auth & staff invitation emails (failing safely with structured warning when unconfigured). Phase 2 adds PostgreSQL transactional outbox (`notifications` with `FOR UPDATE SKIP LOCKED` + lease expiration) and Telegram Bot API.
- **Scheduled Jobs:** Reserved `CRON_SECRET` boundary for Phase 2 scheduler-independent job runners compatible with **Vercel Schedules** (current standard, IANA timezone-aware) as well as legacy Vercel Cron or external HTTP schedulers.

---

## 3. Non-Negotiable System Invariants

1. **Tenant Isolation First:** Every business table has `organization_id NOT NULL`; every query receives server-resolved `orgId` from Better Auth session. Never trust client-supplied `organizationId`.
2. **Immutable Financial Precision:** All money stored as `bigint` minor units (ISO 4217 exponents 0/2/3). FX rates stored as `numeric(18, 8)`. `exchange_rates` is append-only. Financial records store immutable FX snapshots. `organizations.base_currency` locks after the first financial transaction.
3. **7-State Subscription Lifecycle:** `draft`, `pending_payment`, `active`, `past_due`, `expired`, `paused`, `canceled`. `Expiring Soon` is a dynamic query view, never a stored status.
4. **Internal ≠ Upstream Automation:** Never assume third-party subscription providers (AI tools, entertainment, software vendors) offer auto-renewal APIs. Flag `upstream_action_required` instead.
5. **Idempotent Operations:** Use DB unique constraints (`subscription_periods`, `renewal_events`, `notifications.idempotency_key`) and ACID transactions to eliminate double renewals and duplicate sends.
6. **Append-Only Ledger & Audit:** Never overwrite/delete `payments`, `exchange_rates`, or `activity_logs`. Corrections occur via `refunds` or new rate rows.
7. **Server-Side RBAC:** Check Better Auth `hasPermission()` on every server mutation and protected read—never rely on UI hiding alone.

---

## 4. Documentation Map

| File | Role |
| :--- | :--- |
| [PRD.md](PRD.md) | Primary Product Requirements Document & 19-entity logical DB model |
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | Concise architecture & invariant reference (this file) |
| [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) | Chronological record of phases, decisions, and changes |
| [CURRENT_HANDOFF.md](CURRENT_HANDOFF.md) | Current state, open questions, and next-phase kickoff guide |
| [COMPETITOR_ANALYSIS.md](docs/research/COMPETITOR_ANALYSIS.md) | Chargebee, Stripe Billing, Zoho Billing, Recurly analysis |
| [BUSINESS_WORKFLOW_ANALYSIS.md](docs/research/BUSINESS_WORKFLOW_ANALYSIS.md) | 14 workflows, state machine, renewal rules, edge cases |
| [TECHNICAL_FEASIBILITY.md](docs/research/TECHNICAL_FEASIBILITY.md) | Stack feasibility, modular monolith layout, cron/infra notes |
| [INTEGRATION_RESEARCH.md](docs/research/INTEGRATION_RESEARCH.md) | Resend & Telegram APIs, limits, webhooks, 8 templates |
| [UI_UX_RESEARCH.md](docs/research/UI_UX_RESEARCH.md) | Anti-slop SaaS design principles & 10 screen specs |
| [MVP_SCOPE.md](docs/research/MVP_SCOPE.md) | MoSCoW breakdown, Phases 1–3, explicit exclusions |
| [RISK_REGISTER.md](docs/research/RISK_REGISTER.md) | Risk register + 7 unresolved stakeholder questions |
| [PHASE_0_COMPLETION_REPORT.md](docs/research/PHASE_0_COMPLETION_REPORT.md) | Phase 0 acceptance criteria audit & deliverable inventory |
| [PHASE_0_GAP_ANALYSIS.md](docs/research/PHASE_0_GAP_ANALYSIS.md) | Phase 0 architectural gap corrections (Better Auth, RLS pooling, Outbox, FX, Vercel Schedules) |
| [REVERSE_ENGINEERING_FINDINGS.md](docs/research/REVERSE_ENGINEERING_FINDINGS.md) | REA investigation findings across reseller ops, data models, competitors, and UI/UX |
| [PHASE_1_DATABASE_DESIGN.md](docs/architecture/PHASE_1_DATABASE_DESIGN.md) | Phase 1 table ownership (7 Better Auth + 2 App tables vs 12 deferred Phase 2 tables) |
| [PHASE_1_ARCHITECTURE.md](docs/architecture/PHASE_1_ARCHITECTURE.md) | Modular monolith structure, dual Neon driver lifecycle, and email fail-safe boundary |
| [RBAC_PERMISSION_MATRIX.md](docs/architecture/RBAC_PERMISSION_MATRIX.md) | 5-role permission matrix across 11 resources + anti-escalation invariants |
| [ARCHITECTURE_DECISION_RECORDS.md](docs/architecture/ARCHITECTURE_DECISION_RECORDS.md) | ADR-001 through ADR-005 |
| [SECURITY_DESIGN.md](docs/architecture/SECURITY_DESIGN.md) | Threat model, cookie hardening, IDOR prevention, secret redaction |
| [PHASE_1_COMPLETION_REPORT.md](docs/reports/PHASE_1_COMPLETION_REPORT.md) | Phase 1 implementation, verification, migration, and test audit |
| [PHASE_2_DATABASE_DESIGN.md](docs/architecture/PHASE_2_DATABASE_DESIGN.md) | Phase 2 12-table schema, constraints, and Neon safety audit |
| [PHASE_2_ARCHITECTURE_AND_POLICIES.md](docs/architecture/PHASE_2_ARCHITECTURE_AND_POLICIES.md) | ADR-006..010: Renewal policy, transactional outbox, webhooks, scheduler, preview |
| [PHASE_2_COMPLETION_REPORT.md](docs/reports/PHASE_2_COMPLETION_REPORT.md) | Phase 2 implementation, verification, preview, and test audit |
| [PHASE_3_RLS_SECURITY_DESIGN.md](docs/architecture/PHASE_3_RLS_SECURITY_DESIGN.md) | Transaction-scoped PostgreSQL RLS defense-in-depth design |
| [PRODUCTION_ENVIRONMENT_SETUP.md](docs/operations/PRODUCTION_ENVIRONMENT_SETUP.md) | Manual env, Neon, Resend, Telegram, and scheduler setup |
| [DEPLOYMENT_RUNBOOK.md](docs/operations/DEPLOYMENT_RUNBOOK.md) | Staged migration sequence and post-deployment verification |
| [BACKUP_AND_RECOVERY.md](docs/operations/BACKUP_AND_RECOVERY.md) | Neon PITR, branching, retention, rotation, and incident response |
| [PHASE_3_COMPLETION_REPORT.md](docs/reports/PHASE_3_COMPLETION_REPORT.md) | Phase 3 readiness, RLS test results, and approval gates |
| [PHASE_7_PRODUCTION_READINESS_REPORT.md](docs/reports/PHASE_7_PRODUCTION_READINESS_REPORT.md) | Final QA, security/financial audit, and go-live approval gates |
| [PHASE_8_INTEGRATION_AND_DEMO_REPORT.md](docs/reports/PHASE_8_INTEGRATION_AND_DEMO_REPORT.md) | BYOK integration architecture, demo environment & functional matrix |
| [DEMO_GUIDE.md](docs/DEMO_GUIDE.md) | Demo organization access, seeded records, and safe reset guide |

---

## 5. Current Workspace State

All 7 planned phases are complete and verified (`37/37` tests passing, `db:check`/`typecheck`/`lint`/`build` green, `0` `unslop-anything` findings across `160` files). Neon `staging` (`br-shiny-boat-br5t169v`) is live-verified at **29 tables / 22 RLS tables / 22 policies** with `RESOURCE_ENCRYPTION_KEY` set in `.env.local`. Production `main` (`br-billowing-firefly-brji0qnw`), Resend/Telegram credentials, scheduler, and hosting deployment await explicit approval.
