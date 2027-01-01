# Deployment Runbook

**Status:** Pre-deployment checklist ready. **Do NOT deploy or alter DNS/hosting without explicit approval.**

---

## 1. Pre-Deployment Checklist

- [ ] Dedicated Neon project provisioned (`staging` and `main` branches).
- [ ] All required environment variables configured in hosting provider (see [PRODUCTION_ENVIRONMENT_SETUP.md](./PRODUCTION_ENVIRONMENT_SETUP.md)).
- [ ] Local verification passed:
  - `npm.cmd run db:check`
  - `npm.cmd run typecheck`
  - `npm.cmd run lint`
  - `npm.cmd test`
  - `npm.cmd run build`
- [ ] Playwright E2E smoke tests passed against running server.
- [ ] Confirmed `DEV_PREVIEW_MODE` is unset and `/preview` returns HTTP `404` in production.

---

## 2. Database Migration Sequence (Explicit Approval Required)

Run against **`staging` first**, verify, then repeat for `main`:

1. Verify `DATABASE_URL_UNPOOLED` points to the **dedicated** Subscription Management System project and intended branch.
2. Apply Phase 1 schema: `drizzle/0000_long_norman_osborn.sql` (9 tables).
3. Apply Phase 2 schema: `drizzle/0001_numerous_devos.sql` (12 tables; 21 total).
4. Review and apply Phase 3 RLS defense-in-depth: `drizzle/manual/0002_rls_tenant_isolation.sql`.
5. Confirm all 21 tables exist and RLS is enabled on the 14 organization-scoped tables.
6. Verify row-level policies under `app_tenant_user` (`NOBYPASSRLS`).

---

## 3. Post-Deployment Verification

1. **Health Check:** `GET https://<domain>/api/health` -> verify HTTP `200`, `status: "ok"`, expected integration flags, and zero exposed secrets.
2. **Preview Lockdown:** `GET https://<domain>/preview` -> verify HTTP `404`.
3. **Auth & Multi-Tenancy:** Register test org on staging, verify email delivery (if Resend configured), confirm cookies are `HttpOnly`, `Secure`, `SameSite=Lax`.
4. **Job Auth:** Confirm `POST /api/jobs/expiry-monitor` without `CRON_SECRET` returns HTTP `401`.
5. **Webhook Auth:** Confirm `POST /api/webhooks/resend` and `POST /api/webhooks/telegram` with invalid signatures/tokens return HTTP `401`.
6. **Live Outbox Test:** Send controlled staging email and Telegram reminder; confirm provider IDs recorded and webhook delivery status updates.
7. **Scheduler:** Trigger scheduled job once and confirm idempotent second run produces zero duplicates.

---

## 4. Security Headers Verification

[next.config.ts](../../next.config.ts) already sends:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `poweredByHeader: false`
