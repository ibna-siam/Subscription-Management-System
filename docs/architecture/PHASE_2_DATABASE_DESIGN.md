# Phase 2 Database Design & Migration Specification

**Document Status:** Phase 2 — Implemented Locally (Not Applied to Live Neon)  
**Date:** 2027-01-01  
**Migration File:** `drizzle/0001_numerous_devos.sql` (follows Phase 1 `drizzle/0000_long_norman_osborn.sql`)  
**Safety Audit:** Zero `DROP`, `TRUNCATE`, or `DELETE FROM` statements. All business tables enforce `organization_id NOT NULL REFERENCES organization(id) ON DELETE RESTRICT`.

---

## 1. Phase 2 Tables Added (12 Tables — 21 Total with Phase 1)

| Module | Table | Key Constraints & Indexes | Purpose |
| :--- | :--- | :--- | :--- |
| **Customers** | `customers` | `UNIQUE (organization_id, customer_code)`, partial `UNIQUE (organization_id, telegram_chat_id)`, idx `(organization_id, email)`, `(organization_id, phone)`, `(organization_id, status, is_archived)` | Org-scoped subscriber directory, duplicate warning lookups, soft-archive, SHA-256 Telegram link tokens. |
| **Catalog** | `products` | `UNIQUE (organization_id, sku)`, idx `(organization_id, is_active)`, `CHECK` on `product_type` & `fulfillment_mode` | Soft-archivable product catalog with informational `upstream_provider_name`. |
| **Catalog** | `plans` | idx `(organization_id, product_id, is_active)`, `CHECK (interval_count >= 1)`, `CHECK (price_minor >= 0)`, `CHECK (default_grace_period_days >= 0)` | Recurring durations (`day`/`week`/`month`/`year`), `bigint` minor-unit pricing, grace days, default renewal mode. |
| **Finance** | `sales` | `UNIQUE (organization_id, sale_number)`, `CHECK (exchange_rate_to_base > 0)`, non-negative `bigint` checks | Multi-currency sales with immutable FX snapshot, `paid_minor`, `refunded_minor`, and `posted_at`. |
| **Finance** | `sale_items` | idx `(organization_id, sale_id)`, `CHECK (quantity >= 1)`, immutable product/plan/interval/price/FX snapshots | Protects historical sale lines when catalog products or plan prices change. |
| **Finance** | `payments` | Partial `UNIQUE (organization_id, payment_reference)` & `(organization_id, idempotency_key)`, `CHECK (refunded_minor <= amount_minor)` | Append-only collection ledger supporting partial/multiple payments across 5 methods (`cash`, `bank_transfer`, `mfs`, `card`, `other`). |
| **Finance** | `refunds` | Partial `UNIQUE (organization_id, refund_reference)` & `(organization_id, idempotency_key)`, `CHECK (amount_minor > 0)` | Immutable full/partial refund entries referencing original `payment_id` and `sale_id`. |
| **Subscriptions** | `subscriptions` | idx `(organization_id, status, current_period_end)`, `(organization_id, customer_id)`, `CHECK` on 7 statuses | 7-state lifecycle (`draft`, `pending_payment`, `active`, `past_due`, `expired`, `paused`, `canceled`), `upstream_action_required` flag. |
| **Subscriptions** | `subscription_periods` | `UNIQUE (subscription_id, period_number)`, `CHECK (ends_at > starts_at)` | Immutable billing periods with price & FX snapshots. Completed periods are never rewritten for renewals. |
| **Renewals** | `renewal_events` | `UNIQUE (subscription_id, target_period_number)`, idx `(organization_id, status, due_at)` | Manual and automated renewal workflow tracking with duplicate prevention. |
| **Notifications** | `notification_settings` | `UNIQUE (organization_id, event_type)`, `CHECK` on 8 events | Per-org toggles, day offsets, recipients, and optional template overrides. |
| **Notifications** | `notifications` | `UNIQUE (idempotency_key)`, idx `(status, next_attempt_at)`, `(organization_id, created_at)`, `(provider_message_id)` | PostgreSQL transactional outbox with `FOR UPDATE SKIP LOCKED` lease recovery, retry backoff, and dead-letter status. |

## 2. Live Neon Status
- **Connected Neon MCP Org:** `org-sweet-surf-84204283` contains 5 unrelated existing projects (`shuddhobazar-db`, `Professional Portfolio`, `Accounting ERP`, `Portfolio`, `Premium Bangladesh E-Commerce Platform`).
- **No project modified.** `.env.local` is not configured in this workspace.
- Both `drizzle/0000_long_norman_osborn.sql` and `drizzle/0001_numerous_devos.sql` remain local and await explicit user approval and target Neon branch setup.
