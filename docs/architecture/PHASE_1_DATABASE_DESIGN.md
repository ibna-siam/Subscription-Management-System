# Phase 1 Database Design Specification

**Document Status:** Phase 1 — Approved Pre-Migration Specification  
**Date:** 2027-01-01  
**ORM & Dialect:** Drizzle ORM (`drizzle-orm/pg-core`) targeting Neon PostgreSQL (`postgresql`)

---

## 1. Ownership Partitioning & Scope Guardrail

To eliminate duplicate sources of truth (per [PHASE_0_GAP_ANALYSIS.md](../research/PHASE_0_GAP_ANALYSIS.md)) and enforce strict Phase 1 scope boundaries, all logical entities from the Phase 0 ER model are partitioned into three categories:

### A. Better Auth-Owned Tables (Created in Phase 1 — 7 Tables)
Managed by Better Auth core + `organization` plugin via `drizzleAdapter`:
1. `user` — Canonical user identities.
2. `session` — Active sessions, including `active_organization_id` for server-verified tenant context.
3. `account` — Credential (`emailAndPassword` password hash) and future OAuth account bindings.
4. `verification` — Email verification and password reset tokens with expiration.
5. `organization` — Canonical tenant root, extended via Better Auth `additionalFields` with governance, contact, currency, and timezone fields.
6. `member` — Canonical user-to-organization membership and 5-role assignment (`owner`, `admin`, `manager`, `staff`, `viewer`).
7. `invitation` — Canonical staff invitations with role, status (`pending`, `accepted`, `rejected`, `canceled`), inviter, and expiration.

> **Eliminated Redundant Tables:** Custom `organizations`, `memberships`, `roles`, `permissions`, and `role_permissions` tables from Phase 0 are **not created**. Role definitions and resource-action permissions live in `createAccessControl` (`src/modules/rbac/permissions.ts`).

### B. Application-Owned Tables (Created in Phase 1 — 2 Tables)
1. `exchange_rates` — Append-only organization-scoped FX rate ledger.
2. `activity_logs` — Append-only audit trail for governance, auth, staff, settings, and FX mutations.

### C. Future-Phase Tables (Explicitly Deferred to Phase 2 — 12 Tables)
**Do NOT create in Phase 1:** `customers`, `products`, `plans`, `sales`, `sale_items`, `subscriptions`, `subscription_periods`, `renewal_events`, `payments`, `refunds`, `notification_settings`, `notifications`.

---

## 2. Phase 1 Table Schemas & Constraints

### 2.1 `user` (Better Auth Core)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Better Auth user ID |
| `name` | `text` | `NOT NULL` | — | Display name |
| `email` | `text` | `NOT NULL` | `UNIQUE` | Normalized email address |
| `email_verified` | `boolean` | `NOT NULL` | `false` | Verified status |
| `image` | `text` | `NULL` | — | Optional avatar URL |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `NOT NULL` | `now()` | Last update timestamp |

### 2.2 `session` (Better Auth Core + Organization Plugin)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Session ID |
| `expires_at` | `timestamptz` | `NOT NULL` | — | Session expiry |
| `token` | `text` | `NOT NULL` | `UNIQUE` | Opaque session token |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | `NOT NULL` | `now()` | Update timestamp |
| `ip_address` | `text` | `NULL` | — | Client IP |
| `user_agent` | `text` | `NULL` | — | Client User-Agent |
| `user_id` | `text` | `NOT NULL` | `FK -> user.id ON DELETE CASCADE` | Session owner |
| `active_organization_id` | `text` | `NULL` | `FK -> organization.id ON DELETE SET NULL` | Active tenant context |

*Indexes:* `session_user_id_idx (user_id)`, `session_active_org_id_idx (active_organization_id)`.

### 2.3 `account` (Better Auth Core)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Account record ID |
| `account_id` | `text` | `NOT NULL` | — | Provider account identifier |
| `provider_id` | `text` | `NOT NULL` | — | `credential` in Phase 1 |
| `user_id` | `text` | `NOT NULL` | `FK -> user.id ON DELETE CASCADE` | Owner user |
| `access_token` | `text` | `NULL` | — | OAuth token (future) |
| `refresh_token` | `text` | `NULL` | — | OAuth refresh (future) |
| `id_token` | `text` | `NULL` | — | OIDC token (future) |
| `access_token_expires_at` | `timestamptz` | `NULL` | — | Token expiry |
| `refresh_token_expires_at` | `timestamptz` | `NULL` | — | Refresh expiry |
| `scope` | `text` | `NULL` | — | Granted scopes |
| `password` | `text` | `NULL` | — | Scrypt/hashed password |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Created at |
| `updated_at` | `timestamptz` | `NOT NULL` | `now()` | Updated at |

*Indexes:* `account_user_id_idx (user_id)`, `UNIQUE (provider_id, account_id)`.

### 2.4 `verification` (Better Auth Core)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Verification row ID |
| `identifier` | `text` | `NOT NULL` | — | Email or verification target |
| `value` | `text` | `NOT NULL` | — | Verification secret/payload |
| `expires_at` | `timestamptz` | `NOT NULL` | — | Expiration timestamp |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Created at |
| `updated_at` | `timestamptz` | `NOT NULL` | `now()` | Updated at |

*Indexes:* `verification_identifier_idx (identifier)`.

### 2.5 `organization` (Better Auth Organization Plugin + Extended Governance Fields)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Tenant primary key |
| `name` | `text` | `NOT NULL` | — | Organization display name |
| `slug` | `text` | `NOT NULL` | `UNIQUE` | URL-safe unique slug |
| `logo` | `text` | `NULL` | — | Optional logo URL |
| `metadata` | `text` | `NULL` | — | Better Auth serialized metadata |
| `base_currency` | `varchar(3)` | `NOT NULL` | `'USD'`, `CHECK (char_length(base_currency) = 3)` | ISO 4217 base currency |
| `base_currency_locked_at` | `timestamptz` | `NULL` | — | Locked upon first financial tx (Phase 2 policy boundary) |
| `timezone` | `text` | `NOT NULL` | `'UTC'` | IANA timezone identifier |
| `contact_email` | `text` | `NULL` | — | Business contact email |
| `contact_phone` | `text` | `NULL` | — | Business contact phone |
| `contact_address` | `text` | `NULL` | — | Business physical/billing address |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Tenant creation timestamp |
| `updated_at` | `timestamptz` | `NOT NULL` | `now()` | Last profile update timestamp |

### 2.6 `member` (Better Auth Organization Plugin)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Membership ID |
| `organization_id` | `text` | `NOT NULL` | `FK -> organization.id ON DELETE CASCADE` | Owning tenant |
| `user_id` | `text` | `NOT NULL` | `FK -> user.id ON DELETE CASCADE` | Member user |
| `role` | `text` | `NOT NULL` | `'staff'`, `CHECK (role IN ('owner','admin','manager','staff','viewer'))` | Assigned RBAC role |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Membership join timestamp |

*Constraints & Indexes:* `UNIQUE (organization_id, user_id)`, `member_user_id_idx (user_id)`, `member_org_role_idx (organization_id, role)`.

### 2.7 `invitation` (Better Auth Organization Plugin)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `text` | `NOT NULL` | `PRIMARY KEY` | Invitation ID |
| `organization_id` | `text` | `NOT NULL` | `FK -> organization.id ON DELETE CASCADE` | Inviting tenant |
| `email` | `text` | `NOT NULL` | — | Invitee email |
| `role` | `text` | `NOT NULL` | `CHECK (role IN ('owner','admin','manager','staff','viewer'))` | Invited role |
| `status` | `text` | `NOT NULL` | `'pending'` | `pending`, `accepted`, `rejected`, `canceled` |
| `expires_at` | `timestamptz` | `NOT NULL` | — | Invitation expiry timestamp |
| `inviter_id` | `text` | `NOT NULL` | `FK -> user.id ON DELETE CASCADE` | User who issued invite |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Created timestamp |

*Indexes:* `invitation_org_status_idx (organization_id, status)`, `invitation_email_idx (email)`.

### 2.8 `exchange_rates` (Application-Owned, Append-Only)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `uuid` | `NOT NULL` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Rate entry ID |
| `organization_id` | `text` | `NOT NULL` | `FK -> organization.id ON DELETE RESTRICT` | Owning tenant (safe delete) |
| `base_currency` | `varchar(3)` | `NOT NULL` | `CHECK (char_length(base_currency) = 3)` | `1 unit of base_currency = rate quote_currency` |
| `quote_currency` | `varchar(3)` | `NOT NULL` | `CHECK (char_length(quote_currency) = 3)` | Target quote ISO 4217 code |
| `rate` | `numeric(18, 8)` | `NOT NULL` | `CHECK (rate > 0)` | Exact positive FX multiplier |
| `effective_at` | `timestamptz` | `NOT NULL` | — | Timestamp from which rate takes effect |
| `rate_source` | `text` | `NOT NULL` | `'manual'` | e.g., `manual`, `central_bank_ref`, `treasury_desk` |
| `notes` | `text` | `NULL` | — | Optional operator note / correction reason |
| `created_by` | `text` | `NULL` | `FK -> user.id ON DELETE SET NULL` | Actor who recorded rate |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Immutable insertion timestamp |

*Constraints & Indexes:*
- `CHECK (base_currency <> quote_currency)` (`exchange_rates_distinct_currencies_chk`)
- `CHECK (rate > 0)` (`exchange_rates_positive_rate_chk`)
- `UNIQUE (organization_id, base_currency, quote_currency, effective_at)` (`exchange_rates_org_pair_effective_uq`)
- `exchange_rates_lookup_idx (organization_id, base_currency, quote_currency, effective_at DESC, created_at DESC)`
- **Delete Safety:** `ON DELETE RESTRICT` on `organization_id` protects financial ledger history against accidental cascade wipes until explicit tenant archival/deletion workflow clears records; `ON DELETE SET NULL` on `created_by` preserves historical FX rows even if a staff user account is later deleted.

### 2.9 `activity_logs` (Application-Owned, Append-Only)
| Column | Type | Null | Default / Constraint | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `uuid` | `NOT NULL` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Audit entry ID |
| `organization_id` | `text` | `NULL` | `FK -> organization.id ON DELETE SET NULL` | Nullable only for pre-org global auth events (e.g., `auth.user_registered`); required for all org actions |
| `actor_user_id` | `text` | `NULL` | `FK -> user.id ON DELETE SET NULL` | User performing action (nullable for system events) |
| `action` | `text` | `NOT NULL` | — | Canonical dotted action key (e.g., `exchange_rate.created`) |
| `entity_type` | `text` | `NOT NULL` | — | `user`, `organization`, `member`, `invitation`, `exchange_rate`, `settings` |
| `entity_id` | `text` | `NOT NULL` | — | Target entity identifier |
| `correlation_id` | `text` | `NOT NULL` | — | Request correlation ID (`x-correlation-id` / generated UUID) |
| `metadata` | `jsonb` | `NOT NULL` | `'{}'::jsonb` | Secret-redacted structured context |
| `created_at` | `timestamptz` | `NOT NULL` | `now()` | Immutable event timestamp |

*Indexes:*
- `activity_logs_org_created_idx (organization_id, created_at DESC)`
- `activity_logs_org_action_idx (organization_id, action, created_at DESC)`
- `activity_logs_org_actor_idx (organization_id, actor_user_id, created_at DESC)`
- `activity_logs_correlation_idx (correlation_id)`

---

## 3. Phase 1 Entity Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ SESSION : owns
    USER ||--o{ ACCOUNT : authenticates_via
    USER ||--o{ MEMBER : belongs_to
    USER ||--o{ INVITATION : sends
    USER ||--o{ EXCHANGE_RATES : records
    USER ||--o{ ACTIVITY_LOGS : acts_in

    ORGANIZATION ||--o{ SESSION : active_in
    ORGANIZATION ||--o{ MEMBER : includes
    ORGANIZATION ||--o{ INVITATION : issues
    ORGANIZATION ||--o{ EXCHANGE_RATES : owns
    ORGANIZATION ||--o{ ACTIVITY_LOGS : scopes
```

---

## 4. Migration Safety Rules

1. Migrations are generated locally into `drizzle/` via `drizzle-kit generate` using `DATABASE_URL_UNPOOLED`.
2. Every generated `.sql` file is inspected line-by-line before completion.
3. **Live Neon Safety:** No migration is pushed or applied to any live Neon database without explicit user approval.
4. Automated integration tests verify the exact Drizzle schema and SQL constraints locally inside an isolated in-memory Postgres engine (`@electric-sql/pglite`).
