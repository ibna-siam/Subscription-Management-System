# Backup, Recovery & Incident Response Runbook

**Important:** Backup and point-in-time recovery (PITR) settings have **not** been verified on a live Neon project yet because no dedicated project is connected. Verify retention windows in the Neon Console immediately after provisioning.

---

## 1. Neon Backup & Recovery Options

- **Instant Branching (Pre-Migration Snapshot):** Before applying any migration to `main`, create a Neon branch snapshot (e.g., `pre-migration-YYYYMMDD`).
- **Point-in-Time Restore (PITR):** Neon retains history per your plan (Free tier typically has a 6-hour history window; Launch/Scale plans offer longer retention — up to 7–30 days). Verify `history_retention_seconds` on the dedicated project after creation.
- **Logical Backups (`pg_dump`):** For long-term retention outside Neon's PITR window, schedule encrypted `pg_dump` exports using `DATABASE_URL_UNPOOLED` to restricted object storage (never commit dumps to Git).

---

## 2. Recovery Expectations & Migration Rollback Limitations

- **Additive migrations (`0000`, `0001`, `0002`):** Prefer forward-fix migrations over destructive rollbacks in production.
- **Financial & Audit Integrity:** `exchange_rates`, `activity_logs`, `subscription_periods`, `payments`, and `refunds` are append-only / historical ledgers. Never run `TRUNCATE` or `DELETE` to reverse an accounting entry; record reversals/refunds instead.
- **Rollback Strategy:** If a deployment breaks application logic without schema corruption, roll back the application deployment in hosting. If a migration corrupts data, restore from the pre-migration Neon branch or PITR timestamp.

---

## 3. Data Retention

- **Activity Logs & Financial Ledgers:** Retain indefinitely (or per local statutory/tax requirements).
- **Notifications Outbox:** Delivered/dead-letter rows may be archived after operational retention window (e.g., 90–180 days) once approved.
- **Telegram Link Tokens:** Single-use and automatically expire; stored only as SHA-256 hashes.

---

## 4. Credential Rotation

Rotate immediately if exposure is suspected:
1. **`DATABASE_URL` / `DATABASE_URL_UNPOOLED`:** Reset Neon role password in Console -> update env vars -> redeploy.
2. **`BETTER_AUTH_SECRET`:** Rotate key -> update env vars -> redeploy (invalidates active sessions).
3. **`RESEND_API_KEY` / `RESEND_WEBHOOK_SECRET`:** Revoke old key/webhook in Resend -> issue new -> update env vars -> redeploy.
4. **`TELEGRAM_BOT_TOKEN`:** Revoke via `@BotFather` (`/revoke`) -> update env var -> re-register webhook with new `TELEGRAM_WEBHOOK_SECRET`.
5. **`CRON_SECRET`:** Generate new 32+ char secret -> update hosting env & scheduler configuration simultaneously.

---

## 5. Incident Response Checklist

1. Confirm scope (single tenant vs. platform-wide; auth vs. billing vs. notifications).
2. Check `/api/health` and structured JSON logs filtered by `correlationId`.
3. If cross-tenant access is suspected, immediately halt affected routes/jobs, rotate credentials, inspect `activity_logs`, and verify RLS policies.
4. Never paste raw secrets, tokens, or PII into tickets or chat logs.
