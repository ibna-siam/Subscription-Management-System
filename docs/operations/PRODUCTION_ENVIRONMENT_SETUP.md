# Production Environment Setup Guide

**Never commit `.env.local` or expose server secrets via `NEXT_PUBLIC_*`.**

---

## 1. Required Environment Variables

| Variable | Required | Purpose | Format / Source |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | **Yes** | Pooled Neon PostgreSQL URL (`neon-http` + `neon-serverless` `Pool`). | Neon Console -> Connection Details -> Pooled (`-pooler`) endpoint. |
| `DATABASE_URL_UNPOOLED` | **Yes** | Direct Neon URL for `drizzle-kit` migrations and manual DDL. | Neon Console -> Connection Details -> Direct (non-pooled) endpoint. |
| `BETTER_AUTH_SECRET` | **Yes** | Signing key for Better Auth sessions and cookies. | Minimum 32 random chars (`openssl rand -base64 32`). |
| `BETTER_AUTH_URL` | **Yes** | Canonical public URL for Auth callbacks & CSRF origin checks. | e.g., `https://app.yourdomain.com` |
| `APPLICATION_URL` | **Yes** | Base URL for email verification, password reset & invite links. | e.g., `https://app.yourdomain.com` |
| `RESEND_API_KEY` | Optional | Resend API key for live emails. | Resend Dashboard -> API Keys (sending access). |
| `EMAIL_FROM` | Optional | Verified sender address. | e.g., `Billing <no-reply@yourdomain.com>` |
| `RESEND_WEBHOOK_SECRET` | Optional | Svix HMAC signing secret for `/api/webhooks/resend`. | Resend Dashboard -> Webhooks -> Signing Secret (`whsec_...`). |
| `TELEGRAM_BOT_TOKEN` | Optional | Telegram Bot API token from `@BotFather`. | Keep strictly server-side; never log. |
| `TELEGRAM_BOT_USERNAME` | Optional | Public bot username without `@` for `/start <token>` links. | e.g., `YourCompanySubBot` |
| `TELEGRAM_WEBHOOK_SECRET` | Optional | Secret checked against `X-Telegram-Bot-Api-Secret-Token`. | 32–256 URL-safe random chars. |
| `CRON_SECRET` | Optional | Bearer token protecting `/api/jobs/*`. | Minimum 32 random chars. |
| `DEV_PREVIEW_MODE` | Dev Only | Ignored in production; `/preview` always returns HTTP `404` in production. | Leave unset in production. |

---

## 2. Manual Setup Steps

### A. Dedicated Neon PostgreSQL Project
1. Create a **new dedicated Neon project** (do **not** reuse `shuddhobazar-db`, `Accounting ERP`, `Portfolio`, `Professional Portfolio`, or `Premium Bangladesh E-Commerce Platform`).
2. Recommended region: **`aws-ap-southeast-1` (Singapore)** for low latency to Bangladesh/South Asia and alignment with your existing Neon projects.
3. Choose PostgreSQL 17 or 18.
4. Create branches: `main` (production) and `staging` (pre-production verification).
5. Copy pooled connection string -> `DATABASE_URL` and direct connection string -> `DATABASE_URL_UNPOOLED`.

### B. Resend Domain & Webhook
1. Add and verify your sending domain (SPF, DKIM, DMARC DNS records) in Resend.
2. Create a sending-only API key -> `RESEND_API_KEY`.
3. Add a webhook pointing to `https://<your-domain>/api/webhooks/resend` subscribed to `email.delivered`, `email.bounced`, `email.complained`.
4. Copy the `whsec_...` signing secret -> `RESEND_WEBHOOK_SECRET`.

### C. Telegram Bot & Webhook
1. Create a bot via `@BotFather` -> copy token to `TELEGRAM_BOT_TOKEN` and handle to `TELEGRAM_BOT_USERNAME`.
2. Generate a random secret for `TELEGRAM_WEBHOOK_SECRET`.
3. Register the webhook once deployed:
   ```text
   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<your-domain>/api/webhooks/telegram&secret_token=<TELEGRAM_WEBHOOK_SECRET>
   ```
4. Verify bot identity via `getMe` and test `/start <token>` linking with a staging customer.

### D. Scheduler Setup (Vercel Schedules or External HTTP Runner)
- Endpoints are scheduler-independent `POST` handlers (with `GET` fallback) requiring `Authorization: Bearer <CRON_SECRET>`:
  - `POST /api/jobs/expiry-monitor` — recommended every hour (`0 * * * *`)
  - `POST /api/jobs/notification-dispatcher` — recommended every 5 minutes (`*/5 * * * *`)
- See [vercel.json.example](../../vercel.json.example) for a declarative reference.
