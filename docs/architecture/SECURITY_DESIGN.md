# Phase 1 Security Design

**Document Status:** Phase 1 — Final  
**Date:** 2027-01-01

---

## 1. Threat Model & Security Objectives

| Threat Category | Concrete Risk | Phase 1 Control |
| :--- | :--- | :--- |
| **Cross-Tenant Data Leakage / IDOR** | User in Org A reads or mutates exchange rates, members, invitations, settings, or activity logs of Org B by forging IDs or `organizationId`. | Server-resolved `requireTenantContext()` verifying live `member` row in Postgres; mandatory `organizationId` filter on every repository query; cross-tenant integration test suite. |
| **Privilege Escalation** | `staff` or `viewer` calls Server Action/API directly to invite users, promote themselves, or edit org settings; `admin` promotes themselves to `owner` or deletes sole `owner`. | Server-side `requirePermission()` on every mutation & restricted read + explicit role-rank comparison (`assertCanManageRole`) + last-owner count check inside transaction. |
| **Credential & Session Compromise** | Weak cookies, session fixation, brute-force login/reset attacks, or leaked auth tokens. | Better Auth `httpOnly`, `sameSite: "lax"`, `secure` (in production) signed cookies; minimum password strength validation; sliding-window rate limiting on auth & invitation endpoints. |
| **Secret Exposure in Logs / Client** | `DATABASE_URL`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, passwords, or invitation/reset tokens leaked via `NEXT_PUBLIC_*`, error traces, or `activity_logs`. | Zero secrets in `NEXT_PUBLIC_*`; `server-only` guard on env/DB/auth modules; recursive secret redactor on structured logger and `activity_logs.metadata`; safe `AppError` client serialization. |
| **Silent Email Failure / Spoofed Delivery** | System claims verification, password reset, or invitation email succeeded when Resend is unconfigured or returns an error. | `sendTransactionalEmail()` checks config & Resend API response explicitly, never logs raw tokens, and surfaces structured configuration warnings when unconfigured. |
| **XSS / Unsanitized Metadata** | Malicious strings in organization names, user names, FX notes, or audit metadata rendered unsafely. | Strict Zod schema validation & control-character stripping on input; React auto-escaping (zero `dangerouslySetInnerHTML` with user data); HTML entity escaping in transactional email templates. |

---

## 2. Authentication & Cookie Hardening

- **Engine:** Better Auth configured with `BETTER_AUTH_SECRET` (validated minimum 32 characters) and `BETTER_AUTH_URL` / `APPLICATION_URL`.
- **Email & Password Policy:**
  - Minimum 8 characters, maximum 128 characters, trimmed/normalized email (`toLowerCase()`).
  - Email verification supported via `emailVerification.sendOnSignUp` + dedicated `/verify-email` screen and resend capability.
  - Password reset flow via `sendResetPassword` with single-use expiring verification tokens.
- **Cookies:** `httpOnly: true`, `sameSite: "lax"`, `secure: process.env.NODE_ENV === "production"`, prefixed cookie attributes managed by Better Auth.
- **Route Protection:**
  - Next.js proxy/layout guards redirect unauthenticated requests from `(workspace)` and `(onboarding)` routes to `/login` with a safe relative `next` path check (preventing Open Redirect vulnerabilities such as `//evil.example`).

---

## 3. Server-Side Authorization & IDOR Prevention

1. **Frontend Hiding Is UX Only:** UI components hide or disable restricted controls for clarity, **but** every Server Action and Route Handler independently calls `requireTenantContext()` and `requirePermission()`.
2. **Untrusted Client `organizationId`:**
   - Mutation payloads do **not** accept `organizationId` as authority. When an endpoint optionally receives an `expectedOrganizationId` (to detect multi-tab org-switch races), a mismatch against the server session's verified `activeOrganizationId` immediately throws `ForbiddenError ("Active organization changed; refresh and retry")` rather than switching context to the client value!
3. **Entity Ownership Scoping:**
   - `member` operations look up target membership with `WHERE id = $memberId AND organization_id = $activeOrgId`.
   - `invitation` operations look up target invitation with `WHERE id = $invitationId AND organization_id = $activeOrgId`.
   - `exchange_rates` and `activity_logs` queries always bind `WHERE organization_id = $activeOrgId`.

---

## 4. Secret Redaction & Audit Integrity

- **Redacted Keys Pattern:** Any key matching `/password|secret|token|authorization|cookie|api[_-]?key|database_url|credential/i` (case-insensitive, recursive across nested objects and arrays) is replaced with `"[REDACTED]"` before reaching `logger` or `activity_logs.metadata`.
- **Append-Only Audit Trail:** No application repository, service, Server Action, or UI screen exposes update or delete operations on `activity_logs` or `exchange_rates`.
- **Read Restrictions on Audit Logs:** Viewing `activity_logs` requires `activity_logs: ["read"]`, granted strictly to `owner` and `admin`. `manager`, `staff`, and `viewer` receive `403 Access Denied`.

---

## 5. Honest Scope & Non-Claims

- **PostgreSQL RLS:** Documented for Phase 2 hardening with transaction-scoped `SET LOCAL` over `neon-serverless` `Pool`; **not** claimed active in Phase 1.
- **Distributed Rate Limiting:** Phase 1 uses a bounded in-memory sliding-window limiter per instance (zero Redis requirement); multi-region edge/WAF rate limiting can be enabled at the Vercel Firewall layer in production without adding Redis to the application stack.
