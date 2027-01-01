# Business Workflow Analysis

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

---

## 1. Scope & Core Principle

This document specifies the **14 end-to-end business workflows**, the **canonical 7-state subscription lifecycle**, the **manual vs. automated renewal engine rules**, and **critical operational edge cases**.

> **Core Separation Principle:** Internal renewal workflow automation (expiry detection, reminder delivery, renewal queue generation, payment tracking, period roll-forward) is **strictly decoupled** from third-party upstream provider renewal (e.g., an external AI, entertainment, or software vendor's account renewal). The platform **never assumes** an upstream provider offers an auto-renewal API.

---

## 2. Canonical Subscription Lifecycle State Machine

Canonical states stored on `subscriptions.status`:
1. `draft` — Created as a quote/intent, not yet confirmed for payment.
2. `pending_payment` — Confirmed sale awaiting full or qualifying initial payment.
3. `active` — Valid paid period currently running (`current_period_start <= now < current_period_end`).
4. `past_due` — Current period ended without confirmed renewal payment, within configurable `grace_period_days` (`now <= grace_ends_at`).
5. `expired` — Grace period elapsed (or no grace period configured) with no renewal payment confirmed.
6. `paused` — Temporarily suspended by authorized staff; billing/expiry clock handling explicitly logged.
7. `canceled` — Permanently terminated by staff or customer request (effective immediately or at period end via `cancel_at_period_end`).

> **Important Note on "Expiring Soon":** `Expiring Soon` is **not** a stored database status. It is a dynamic operational view/query over `status = 'active'` where `current_period_end` falls within the organization's configured reminder window (e.g., next 7 days). This prevents status flapping and preserves accurate active-subscriber reporting.

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending_payment: Confirm sale / order
    draft --> active: Confirm with full payment
    draft --> canceled: Discard / cancel draft

    pending_payment --> active: Qualifying payment recorded
    pending_payment --> expired: Payment window lapsed
    pending_payment --> canceled: Order canceled before activation

    active --> past_due: Period ended & grace_period_days > 0
    active --> expired: Period ended & grace_period_days = 0
    active --> active: Early/on-time renewal confirmed (new period)
    active --> paused: Staff pauses subscription
    active --> canceled: Immediate cancel (or at period end)

    paused --> active: Staff resumes subscription
    paused --> canceled: Staff cancels paused subscription

    past_due --> active: Late renewal payment confirmed
    past_due --> expired: Grace period elapsed (now > grace_ends_at)
    past_due --> canceled: Staff/customer cancels during grace

    expired --> active: Reactivation / new renewal period paid
    expired --> canceled: Archived / closed permanently

    canceled --> [*]
```

---

## 3. End-to-End Business Workflows (14 Workflows)

### Workflow 1: Organization Registration
- **Actor:** Prospective Owner
- **Trigger:** User signs up via Better Auth (email/password or configured auth method) and submits onboarding form.
- **Steps:**
  1. Authenticate/create `users` record.
  2. Create `organizations` record with name, slug, timezone (IANA, e.g., `Asia/Dhaka` or `UTC`), and initial `base_currency` (ISO 4217).
  3. Create `memberships` record assigning the `owner` role.
  4. Seed default `notification_settings` for the 8 configurable events (`expiry_7d`, `expiry_3d`, `expiry_1d`, `expiry_today`, `post_expiry`, `payment_received`, `renewal_confirmed`, `payment_due`) with sensible defaults (disabled until Resend/Telegram config verified).
  5. Record `organization.created` in `activity_logs`.
- **Rules:** `base_currency` remains editable **only** until the first financial transaction (`sale`, `payment`, `refund`) exists for the organization.

### Workflow 2: Customer Creation
- **Actor:** `owner`, `admin`, `manager`, or `staff`
- **Trigger:** Staff creates a customer record manually (or imports in post-MVP).
- **Steps:**
  1. Validate required fields (`display_name`, at least one contact method: `email`, `phone`, or `telegram_username`).
  2. Check duplicate warning within the same `organization_id` (case-insensitive email / normalized phone).
  3. Optionally generate a secure, single-use Telegram link token so the customer can connect their `telegram_chat_id` via `/start <token>`.
  4. Persist `customers` row scoped to `organization_id`.
  5. Write `customer.created` to `activity_logs`.
- **Rules:** Uniqueness checks are strictly scoped per `organization_id`. A customer email may legitimately exist across two separate tenants.

### Workflow 3: Product Creation
- **Actor:** `owner`, `admin`, or `manager`
- **Trigger:** Staff adds a catalog product (e.g., "ChatGPT Plus Team Seat", "Adobe Creative Cloud", "Gym Membership").
- **Steps:**
  1. Enter `name`, `category`, `description`, `product_type` (`digital_reseller`, `ai_tool`, `entertainment`, `software_license`, `physical_membership`, `other`).
  2. Specify `fulfillment_mode` (`manual_provision`, `seat_assignment`, `license_key`, `physical_access`).
  3. Optionally record `upstream_provider_name` and `default_cost_note` (informational only—no assumption of external API).
  4. Persist `products` row (`is_active = true`).
  5. Write `product.created` to `activity_logs`.
- **Rules:** Products with historical sales/subscriptions cannot be hard-deleted; they are archived (`is_active = false`).

### Workflow 4: Plan Creation
- **Actor:** `owner`, `admin`, or `manager`
- **Trigger:** Staff defines a sellable pricing plan under a product (e.g., "Monthly", "Quarterly", "Annual").
- **Steps:**
  1. Select parent `product_id` (verified to belong to the same `organization_id`).
  2. Configure `billing_interval` (`day`, `week`, `month`, `year`) and `interval_count` (integer >= 1).
  3. Set default `currency` (ISO 4217) and `price_minor` (integer minor units, `bigint`).
  4. Set `default_grace_period_days` (default `0`, configurable >= 0) and `default_renewal_mode` (`manual` or `automated_workflow`).
  5. Persist `plans` row (`is_active = true`).
  6. Write `plan.created` to `activity_logs`.
- **Rules:** Editing a plan's price affects **only future sales/renewals**. Existing `sale_items` and `subscription_periods` retain immutable price/FX snapshots.

### Workflow 5: Subscription Sale
- **Actor:** `owner`, `admin`, `manager`, or `staff`
- **Trigger:** Staff sells one or more subscription plans to a customer.
- **Steps:**
  1. Select `customer_id` (org-scoped).
  2. Add one or more `sale_items` referencing active `plan_id`s (with quantity, unit price override if role permits, and optional discount).
  3. Select transaction `currency`. If transaction `currency != org.base_currency`, look up the latest `exchange_rates` row (`effective_at <= now`) or require an explicit manual rate entry (which appends a new `exchange_rates` row—never overwriting existing rates).
  4. Compute `subtotal_minor`, `discount_minor`, `tax_minor`, `total_minor`, and immutable base equivalents (`exchange_rate_to_base`, `total_base_minor`).
  5. Create `sales` (`status = 'open'` or `'draft'`), `sale_items`, and initial `subscriptions` (`status = 'draft'` or `'pending_payment'`).
  6. Write `sale.created` to `activity_logs`.
- **Rules:** All sales and their items share one transaction currency for clarity; multi-currency purchases require separate sale records.

### Workflow 6: Payment Collection
- **Actor:** `owner`, `admin`, `manager`, or `staff`
- **Trigger:** Customer pays via bank transfer, mobile wallet, cash, card link, crypto, or external gateway (collected out-of-band in MVP).
- **Steps:**
  1. Open the sale or pending renewal event.
  2. Record payment details: `amount_minor`, `currency`, `payment_method`, `reference_code`, `paid_at`, and optional proof attachment metadata/note.
  3. If `payment.currency != org.base_currency`, snapshot `exchange_rate_to_base` and `amount_base_minor`.
  4. If `payment.currency != sale.currency`, require explicit settlement amount mapped to the sale currency (see Edge Case 8).
  5. Verify cumulative confirmed payments vs. `sale.total_minor` inside an atomic database transaction (`neon-serverless` `Pool`).
  6. Enqueue `payment_received` notification into `notifications` outbox (if enabled).
  7. Write `payment.recorded` to `activity_logs`.
- **Rules:** Recording a payment **never** mutates historical FX rows. Duplicate submissions are guarded by optional idempotency key / `reference_code` warning per org.

### Workflow 7: Subscription Activation
- **Actor:** System (upon qualifying payment) or authorized Staff (`owner`, `admin`, `manager`)
- **Trigger:** Full payment recorded (or authorized override for credit/post-paid terms).
- **Steps (Single ACID Transaction):**
  1. Transition `subscriptions.status` from `draft`/`pending_payment` to `active`.
  2. Create `subscription_periods` row (`period_number = 1`, `starts_at`, `ends_at`, `status = 'active'`, immutable price & FX snapshot).
  3. Update `subscriptions.current_period_start`, `current_period_end`, and compute `grace_ends_at = ends_at + grace_period_days`.
  4. Link `sale_item_id` and `payment_id` for traceability.
  5. Write `subscription.activated` to `activity_logs`.
- **Rules:** For manual fulfillment products (e.g., AI seat assignment or license key), record `fulfillment_status` (`pending` / `fulfilled`) separately so staff see unfulfilled active subscriptions in their queue without blocking financial activation tracking.

### Workflow 8: Expiry Monitoring
- **Actor:** Scheduled Cron Job (`/api/cron/expiry-monitor`) + Dashboard operational view
- **Trigger:** Daily/periodic UTC schedule (`CRON_SECRET` authenticated).
- **Steps:**
  1. Query active subscriptions across organizations using each org's configured `timezone` for date-boundary comparison.
  2. Identify subscriptions matching reminder offsets (`expiry_7d`, `expiry_3d`, `expiry_1d`, `expiry_today`).
  3. Transition subscriptions where `now >= current_period_end`:
     - If `grace_period_days > 0` and `now < grace_ends_at` -> transition `active` -> `past_due`, create/update `renewal_events` (`status = 'awaiting_payment'`), enqueue `payment_due` (if configured).
     - If `grace_period_days = 0` or `now >= grace_ends_at` -> transition `active`/`past_due` -> `expired`, enqueue `post_expiry` (if configured).
  4. Deduplicate notification inserts using unique `idempotency_key` (`orgId:subscriptionId:periodId:eventType:channel:dateBucket`).
  5. Record job summary and any transitions in `activity_logs` (actor type: `system`).

### Workflow 9: Customer Follow-Up
- **Actor:** `staff`, `manager`, `admin`, `owner`
- **Trigger:** Renewal queue / expiring-soon list / `past_due` alert / customer reply to Telegram/Email.
- **Steps:**
  1. Filter Subscriptions by `Expiring Soon` (dynamic query), `past_due`, or `Renewal Queue`.
  2. Review customer contact channels, past payment reliability, and notification delivery status (`sent`/`delivered`/`failed`).
  3. Contact customer (via manual follow-up note, WhatsApp/phone externally, or re-triggering an Email/Telegram reminder).
  4. Log follow-up interaction note and next follow-up date on `renewal_events` / `activity_logs`.

### Workflow 10: Renewal Confirmation
- **Actor:** Staff (for `manual` renewal mode) or System + Staff confirmation (for `automated_workflow` mode)
- **Trigger:** Customer agrees to renew for the next billing cycle.
- **Steps:**
  1. Create or advance a `renewal_events` record (`status = 'pending_confirmation'` -> `'awaiting_payment'`).
  2. Lock the quoted renewal plan, currency, price, and FX snapshot for the pending renewal sale.
  3. Note explicitly whether upstream vendor renewal is required (`upstream_action_required = true/false`).
  4. Enqueue `payment_due` notification if payment has not yet been received.
  5. Write `renewal.initiated` to `activity_logs`.

### Workflow 11: Payment Recording (Renewal)
- **Actor:** `owner`, `admin`, `manager`, or `staff`
- **Trigger:** Customer submits renewal payment.
- **Steps:**
  1. Follow Workflow 6 linked to the renewal `sale_id` and `renewal_event_id`.
  2. Confirm full payment settles the renewal sale balance.
  3. Mark `renewal_events.status = 'paid'`.
  4. Immediately invoke Workflow 12 within the same ACID transaction.

### Workflow 12: New Subscription Period Creation
- **Actor:** System (atomic step after Workflow 11)
- **Trigger:** Qualifying renewal payment confirmed.
- **Steps (Single ACID Transaction):**
  1. Calculate new period boundaries:
     - **Early or On-Time Renewal** (`status = 'active'` and `paid_at <= current_period_end`): `starts_at = current_period_end` (stacks onto end of current period—zero lost days).
     - **Grace-Period Renewal** (`status = 'past_due'`): Configurable org policy—default **preserve continuity** (`starts_at = previous current_period_end`), or **reset from payment date** (`starts_at = paid_at`) for interrupted access.
     - **Expired Reactivation** (`status = 'expired'`): `starts_at = activation_date` (no retroactive billing for dead time).
  2. Compute `ends_at` using plan `billing_interval` and `interval_count` in the org's timezone rules (clamping month-end dates, e.g., Jan 31 + 1 month -> Feb 28/29).
  3. Close prior `subscription_periods` row (`status = 'completed'`) and insert new `subscription_periods` row (`period_number = prev + 1`, `status = 'active'`, immutable price & FX snapshot).
  4. Update `subscriptions` (`status = 'active'`, `current_period_start`, `current_period_end`, `grace_ends_at`).
  5. Mark `renewal_events.status = 'completed'`.
  6. Enqueue `renewal_confirmed` notification into `notifications` outbox.
  7. Write `subscription.renewed` to `activity_logs`.

### Workflow 13: Subscription Expiration
- **Actor:** System (scheduled cron) or authorized Staff
- **Trigger:** Period ends and grace period (if any) expires without renewal payment.
- **Steps:**
  1. Transition `subscriptions.status` -> `expired`.
  2. Mark active `subscription_periods.status` -> `expired`.
  3. Mark open `renewal_events.status` -> `lapsed`.
  4. Enqueue `post_expiry` notification (once, deduplicated by `idempotency_key`, plus optional follow-up offsets if configured).
  5. Write `subscription.expired` to `activity_logs`.

### Workflow 14: Cancellation and Refunds
- **Actor:** `owner`, `admin`, or `manager` (staff typically cannot issue refunds without elevated role)
- **Trigger:** Customer requests cancellation and/or refund.
- **Steps:**
  1. **Cancellation:**
     - *Immediate:* Transition `subscriptions.status` -> `canceled`, set `canceled_at`, `cancel_reason`, mark pending `renewal_events` -> `canceled`.
     - *At Period End:* Set `cancel_at_period_end = true`; subscription stays `active` until `current_period_end`, then cron transitions directly to `canceled` (skipping renewal reminders and `past_due`).
  2. **Refund (Full or Partial):**
     - Create `refunds` row referencing `payment_id` and `sale_id`, validating `sum(refunds.amount_minor) <= payment.amount_minor`.
     - Preserve original `payment` row untouched (append-only financial ledger); store refund FX snapshot (`exchange_rate_to_base`, `amount_base_minor` at refund time, or original rate per org policy—see Edge Case 5).
     - Update `payments.status` (`partially_refunded` or `refunded`) and `sales.status` accordingly.
  3. Write `subscription.canceled` and/or `refund.recorded` to `activity_logs`.

---

## 4. Renewal Engine: Manual vs. Automated Renewal Workflow

| Dimension | Manual Renewal Mode | Automated Renewal Workflow Mode |
| :--- | :--- | :--- |
| **Typical Use Case** | One-off/custom reseller deals, negotiated prices, VIP customers | Standard recurring plans with predictable billing intervals |
| **Expiry Detection** | Cron flags expiring subscriptions in dashboard queue | Cron flags expiring subscriptions AND automatically opens a `renewal_events` record |
| **Reminder Scheduling** | Manual send or opt-in event reminders | Automatically enqueues configured `expiry_7d`, `expiry_3d`, `expiry_1d`, `expiry_today`, `post_expiry`, `payment_due` |
| **Renewal Eligibility** | Staff manually reviews and initiates renewal | System checks eligibility: `status IN ('active', 'past_due')`, `cancel_at_period_end = false`, `plan.is_active = true`, no open `renewal_event` for next period |
| **Draft Renewal Sale** | Created only when staff clicks "Renew" | Automatically creates `renewal_events` (`awaiting_payment`) + optional pending renewal `sale` record ahead of expiry |
| **Payment Confirmation** | Staff records received payment | Staff records received payment (MVP has no auto-charging gateway) |
| **Period Creation** | Triggered atomically on payment confirmation | Triggered atomically on payment confirmation |
| **Failed / Missing Payment** | Stays in manual follow-up queue; moves `past_due` -> `expired` | Moves `active` -> `past_due` -> `expired` on schedule; triggers `payment_due` and `post_expiry` reminders |
| **Duplicate Prevention** | UI warns if open renewal exists | DB unique constraint on `(subscription_id, target_period_number)` in `renewal_events` & `subscription_periods` |
| **Job Retries** | N/A (human-driven) | Cron jobs are fully idempotent; transient notification failures retry with exponential backoff up to max attempts, then `dead_letter` |
| **Renewal History** | Full trail in `renewal_events`, `subscription_periods`, `activity_logs` | Identical full trail with `trigger_source = 'automated_workflow'` |

> **Explicit Third-Party Provider Boundary:** Neither mode logs into, scrapes, or assumes an API exists on upstream vendors (e.g., OpenAI, Netflix, Adobe, Microsoft). When a plan represents a resold third-party subscription, the renewal workflow tracks `upstream_action_required` so staff know to manually execute or verify the upstream renewal after confirming customer payment.

---

## 5. Edge Case Analysis

1. **Partial Payments:** A sale totals `$100.00` and the customer pays `$60.00`. `sales.status` becomes `partially_paid`. By default, `subscriptions.status` remains `pending_payment` until the full `$100.00` is settled. Authorized roles (`owner`/`admin`/`manager`) may explicitly activate with an audited override flag if offering installment/credit terms.
2. **Early Renewal:** Customer pays 5 days before `current_period_end`. The new `subscription_periods` row starts at `current_period_end`, preserving the remaining 5 paid days. `renewal_events` prevents generating a second renewal notice for that already-renewed cycle.
3. **Late Renewal (During Grace vs. After Expiry):**
   - Within `past_due`: org setting `late_renewal_anchor` chooses between `previous_period_end` (no free gap) or `payment_date` (restart clock on access restoration).
   - After `expired`: always restarts from `activation_date` (reactivation).
4. **Mid-Cycle Plan Changes (Upgrade/Downgrade):** MVP does **not** perform automated fractional proration calculations. Staff either (a) schedule the new plan for the next renewal cycle, or (b) cancel the current subscription (with an optional partial refund/credit recorded manually) and start a new subscription immediately.
5. **Refunds With vs. Without Cancellation:** A goodwill partial refund (e.g., 20% service credit) does **not** cancel the subscription. Full refunds prompt the user with an explicit checkbox ("Also cancel this subscription?"). Refund FX records store the refund-date rate alongside the original payment's rate reference so FX gains/losses remain auditable.
6. **Duplicate Renewal Protection:** Double-clicking "Confirm Renewal" or concurrent cron invocations cannot create duplicate periods or send duplicate emails/Telegram messages because of:
   - `UNIQUE (subscription_id, period_number)` on `subscription_periods`
   - `UNIQUE (subscription_id, target_period_number)` on `renewal_events`
   - `UNIQUE (idempotency_key)` on `notifications`
   - `SELECT ... FOR UPDATE` / conditional transactional update inside `neon-serverless` `Pool`.
7. **Timezone & Month-End Boundary Expirations:** All timestamps are persisted in UTC (`timestamptz`), while reminder day offsets (`7d`, `3d`, `1d`, `today`) are evaluated against the organization's configured IANA timezone. Monthly renewals starting Jan 31 clamp to Feb 28 (or Feb 29 in leap years), storing `billing_anchor_day = 31` if preserving end-of-month rhythm is desired.
8. **Deleted or Deactivated Plans/Products:** Historical records remain intact because products/plans are soft-archived (`is_active = false`). If an active subscription references an archived plan, automated renewal flags it as `requires_manual_plan_selection` rather than failing silently or renewing at an obsolete price.
9. **Multi-Currency Payment vs. Sale Currency Mismatch:** Ideally payments match `sale.currency`. If a customer pays in another currency (e.g., sale in `USD`, customer transfers `BDT`), the staff member must record the exact `settled_sale_currency_minor` credited against the sale plus the received `amount_minor`, `currency`, and `exchange_rate_to_base` snapshot. Neither historical rate is overwritten.
10. **Paused Subscription Resumption:** On pause, `paused_at` is recorded. On resume, staff chooses whether to **extend `current_period_end`** by the paused duration (default for service outages/customer holds) or keep the original end date. Every pause/resume writes to `activity_logs`.
