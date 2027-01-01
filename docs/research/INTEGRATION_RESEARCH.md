# Integration Research: Resend & Telegram Bot API

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

---

## 1. Overview

MVP notification delivery relies on two primary external messaging providers:
1. **Resend API** — Transactional and reminder **email** delivery.
2. **Telegram Bot API** — Real-time operational and customer reminder **chat** delivery.

Both providers are isolated behind a common `NotificationAdapter` interface inside the `notifications` module, driven by a PostgreSQL **outbox table** (`notifications`) with idempotency keys, delivery tracking, retry backoff, and dead-letter visibility.

---

## 2. Resend API Analysis

### 2.1 Authentication & Configuration
- **Auth Mechanism:** Bearer API Key (`Authorization: Bearer re_...`) passed over HTTPS.
- **Platform vs. Per-Org Strategy (MVP):**
  - *Recommended MVP Default:* Single platform Resend account with verified sending domain (`noreply@yourdomain.com`), setting org-specific `Reply-To` header and sender display name (`"Acme Subs via <Platform>"`).
  - *Optional Org Override (Post-MVP / Launch+):* Allow organizations to connect their own verified domain or encrypted Resend API key (encrypted at rest using AES-256-GCM with an env-managed KMS/master key).
- **DNS Requirements:** Verified SPF, DKIM, and recommended DMARC records on the sending domain before production launch.

### 2.2 Rate Limits & Quotas (Verified Official Docs)
- **Default API Rate Limit:** **10 requests per second per team** (shared across all API keys).
- **Rate-Limit Error:** HTTP `429 Too Many Requests` with standard IETF headers:
  - `ratelimit-limit` — Max requests allowed in current window.
  - `ratelimit-remaining` — Remaining requests in current window.
  - `ratelimit-reset` — Seconds until reset.
  - `retry-after` — Seconds to wait before retrying.
- **Sending Quotas:** Free tier allows **100 emails/day** and **3,000 emails/month**; paid plans raise caps by tier.
- **Critical Quota Behavior:** If blocked by daily/monthly quota (`429` with `daily_quota_exceeded` or `monthly_quota_exceeded`), **Resend does NOT automatically queue or retry** the email. Our outbox must treat quota `429` as retryable after a longer cooldown (or surface an org/admin alert).

### 2.3 Delivery Tracking & Webhooks
- Persist `provider_message_id` returned by Resend upon send.
- Webhook endpoint: `POST /api/webhooks/resend`.
- Verify webhook signature (Svix headers / signing secret provided by Resend) before trusting payloads.
- Tracked webhook events mapped to `notifications.status`:
  - `email.sent` -> `sent`
  - `email.delivered` -> `delivered`
  - `email.delivery_delayed` -> `delayed` (soft bounce; **Resend retries automatically behind the scenes**)
  - `email.bounced` -> `bounced` (hard bounce; **Resend does NOT retry**; flag customer email as invalid/unreachable)
  - `email.complained` -> `complained` (spam complaint; suppress future marketing/automated reminders pending review)
- **Resend Webhook Retry Schedule:** On non-2xx responses, Resend retries automatically with exponential backoff: immediate, 5s, 5m, 30m, 2h, 5h, 10h, 10h+ (and disables persistently failing endpoints with an email alert). Failed payloads can also be manually replayed from the Resend Dashboard.

---

## 3. Telegram Bot API Analysis

### 3.1 Authentication & Configuration
- **Auth Mechanism:** Unique Bot Token issued by `@BotFather` (`123456:ABC-DEF...`).
- **Base URL:** `https://api.telegram.org/bot<token>/METHOD_NAME` (HTTPS only).
- **Platform vs. Per-Org Strategy:**
  - *Recommended MVP Default:* Single shared platform bot (low setup friction; customers link easily via deep link `https://t.me/<BotUsername>?start=<one_time_token>`).
  - *Optional Per-Org Custom Bot (Post-MVP):* Organizations wanting white-label branding can store an encrypted bot token and dedicated webhook path `/api/webhooks/telegram/[orgId]`.
- **Security Note:** Never expose bot tokens in client bundles, logs, URLs printed to error trackers, or `activity_logs`. Tokens are revocable/regenerable instantly via `@BotFather`.

### 3.2 Webhooks & Verification
- Register webhook via `setWebhook` passing public HTTPS URL and a random `secret_token`.
- **Crucial Security Detail:** Telegram does **not** cryptographically sign webhook payloads with HMAC. Verification relies strictly on matching the incoming **`X-Telegram-Bot-Api-Secret-Token`** HTTP header (using timing-safe equality comparison).
- Always return HTTP `200 OK` quickly for valid updates (avoiding Telegram retry loops for application-level errors).

### 3.3 Customer Chat Linking Flow (`/start <token>`)
Telegram bots cannot initiate messages to a user by `@username` alone; the user must first start the bot so the system captures their numeric `chat_id`.
1. Staff generates a secure, expiring (e.g., 48-hour), single-use random token stored hashed in `customers` (or link-token table/column) tied to `(organization_id, customer_id)`.
2. Staff shares the deep link: `https://t.me/<BotUsername>?start=<token>`.
3. Customer opens Telegram and clicks **Start**, sending `/start <token>` to the bot.
4. Webhook validates `X-Telegram-Bot-Api-Secret-Token`, hashes `<token>`, looks up matching un-expired token, stores `customers.telegram_chat_id` and `telegram_linked_at`, clears/invalidates the token, and replies with a confirmation message naming the organization.
5. Customer can send `/stop` or block the bot at any time -> mark `telegram_opt_in = false` (or capture `403 Forbidden: bot was blocked by the user` on send).

### 3.4 `sendMessage` & Rate Limits (Verified Official Docs)
- **Method:** `POST /sendMessage` with JSON body `{ chat_id, text, parse_mode: "HTML" }` (HTML escaping is safer and less brittle than `MarkdownV2`).
- **Payload Limit:** `text` max **4,096 characters** after entity parsing.
- **Flood Limits (Standard Free Tier):**
  - **Private Chat:** Max **~1 message per second** to the same individual chat.
  - **Group Chat:** Max **20 messages per minute** in the same group chat.
  - **Global Broadcast:** Max **~30 messages per second** across all chats.
  - Shared across message-modifying methods (`sendMessage`, `editMessageText`, `deleteMessage`).
- **Rate-Limit Error:** HTTP `429 Too Many Requests` containing `parameters.retry_after` (seconds to wait). Our dispatcher must honor `retry_after` directly before requeuing.
- **Permanent Failures:** HTTP `403` (bot blocked / user deactivated) or `400` (chat not found) -> mark `failed` immediately (no retries), flag customer's Telegram channel as disconnected.

---

## 4. Shared Outbox, Retry & Idempotency Strategy

Every notification attempt passes through the `notifications` table:

1. **Idempotency Key Format:**
   `{organizationId}:{entityType}:{entityId}:{eventType}:{channel}:{bucket}`
   - Example (reminder): `org_12:sub:sub_99:expiry_3d:telegram:p2`
   - Example (payment): `org_12:pay:pay_44:payment_received:email:once`
   - Enforced by a `UNIQUE` index on `notifications.idempotency_key` so repeated cron runs or concurrent workers never send duplicates.
2. **Status Lifecycle:** `queued` -> `processing` -> `sent` -> `delivered` (via webhook for email) | `retry_scheduled` | `failed` (permanent, e.g., hard bounce / blocked bot) | `dead_letter` (exhausted max retries) | `skipped` (channel disabled / customer opted out).
3. **Retry & Backoff Schedule (Transient Failures: `5xx`, network timeout, `429`):**
   - For `429`, honor `retry-after` (Resend) or `parameters.retry_after` (Telegram) plus small jitter.
   - Otherwise exponential backoff: `1m` -> `5m` -> `15m` -> `1h` -> `6h` (max 5 attempts -> `dead_letter`).
4. **Concurrency Safety:** Dispatcher claims rows with `UPDATE ... WHERE status IN ('queued','retry_scheduled') AND next_retry_at <= now()` with a stale-lock recovery threshold (e.g., `processing` older than 5 minutes).
5. **Security & Privacy:**
   - Do not include sensitive secrets (passwords, full payment card numbers, upstream account credentials) inside email/Telegram bodies.
   - Escape all dynamic customer/product strings before rendering HTML templates for both Resend and Telegram `HTML` parse mode.
   - Mask API keys/tokens in UI responses (show last 4 chars only).

---

## 5. Configurable Notification Events & Templates

All 8 events are configurable per organization via `notification_settings`:
- `is_enabled` (boolean)
- `offset_days` (integer; negative = before expiry, `0` = expiry date, positive = after expiry; `null` for transactional events)
- `email_enabled` (boolean)
- `telegram_enabled` (boolean)
- `subject_template` / `body_template` (optional org override, with safe default templates)

| Event Key | Default Timing | Trigger Type | Variables Available |
| :--- | :--- | :--- | :--- |
| `expiry_7d` | `-7` days before `current_period_end` | Scheduled | `customerName`, `orgName`, `productName`, `planName`, `expiryDate`, `renewalAmount` |
| `expiry_3d` | `-3` days before `current_period_end` | Scheduled | Same as above |
| `expiry_1d` | `-1` day before `current_period_end` | Scheduled | Same as above |
| `expiry_today` | `0` (on `current_period_end` in org TZ) | Scheduled | Same as above |
| `post_expiry` | `+1` day after expiry (or grace end) | Scheduled | Same + `graceEndsAt` (if applicable) |
| `payment_received` | Immediate on payment recorded | Event | `customerName`, `orgName`, `amountPaid`, `currency`, `paymentRef`, `saleRef`, `remainingBalance` |
| `renewal_confirmed` | Immediate on new period created | Event | `customerName`, `orgName`, `productName`, `planName`, `newPeriodStart`, `newPeriodEnd`, `amountPaid` |
| `payment_due` | On renewal event open / `past_due` transition | Event / Scheduled | `customerName`, `orgName`, `productName`, `planName`, `amountDue`, `dueDate`, `graceEndsAt` |

### Default Template Examples

**`expiry_7d` (Email Subject / Telegram):**
- Subject: `Reminder: Your {{productName}} subscription renews in 7 days`
- Body: `Hi {{customerName}}, your {{productName}} ({{planName}}) subscription with {{orgName}} is set to expire on {{expiryDate}}. Renewal amount: {{renewalAmount}}. Reply to this message or contact our team to confirm your renewal.`

**`expiry_3d`:**
- Subject: `3 days left on your {{productName}} subscription`
- Body: `Hi {{customerName}}, your {{productName}} ({{planName}}) subscription expires in 3 days ({{expiryDate}}). Please let us know when you are ready to renew ({{renewalAmount}}).`

**`expiry_1d`:**
- Subject: `Action needed: {{productName}} expires tomorrow`
- Body: `Hi {{customerName}}, your {{productName}} ({{planName}}) subscription expires tomorrow ({{expiryDate}}). To avoid interruption, please confirm your renewal payment of {{renewalAmount}}.`

**`expiry_today`:**
- Subject: `Your {{productName}} subscription expires today`
- Body: `Hi {{customerName}}, your {{productName}} ({{planName}}) subscription expires today ({{expiryDate}}). Contact {{orgName}} to complete renewal ({{renewalAmount}}).`

**`post_expiry`:**
- Subject: `Your {{productName}} subscription has expired`
- Body: `Hi {{customerName}}, your {{productName}} ({{planName}}) subscription expired on {{expiryDate}}. You can reactivate anytime by contacting {{orgName}} ({{renewalAmount}}).`

**`payment_received`:**
- Subject: `Payment received — {{orgName}} ({{paymentRef}})`
- Body: `Hi {{customerName}}, we received your payment of {{amountPaid}} (Ref: {{paymentRef}}). Sale: {{saleRef}}. Remaining balance: {{remainingBalance}}. Thank you!`

**`renewal_confirmed`:**
- Subject: `Renewal confirmed: {{productName}} ({{planName}})`
- Body: `Hi {{customerName}}, your {{productName}} ({{planName}}) subscription has been renewed! New active period: {{newPeriodStart}} to {{newPeriodEnd}}. Amount recorded: {{amountPaid}}.`

**`payment_due`:**
- Subject: `Payment due for {{productName}} — {{amountDue}}`
- Body: `Hi {{customerName}}, a payment of {{amountDue}} is due for your {{productName}} ({{planName}}) subscription by {{dueDate}}. Please reach out to {{orgName}} once paid so we can update your account.`

---

## 6. Unverified / Future Considerations

- Exact custom SMTP / BYO-domain provisioning flows for Resend multi-tenant customer accounts require plan-level verification before Phase 3.
- Telegram paid broadcasts (up to ~1,000 msg/sec via Telegram Stars) are unnecessary for MVP and excluded from scope.
- WhatsApp Business API is excluded from MVP due to Meta template approval overhead and per-conversation costs.
