# Five-Role RBAC Permission Matrix

**Document Status:** Phase 1 — Final  
**Date:** 2027-01-01  
**Implementation Source:** `src/modules/rbac/permissions.ts` (Better Auth `createAccessControl`)

---

## 1. Roles Overview & Hierarchy

Role rank (highest to lowest):
1. **`owner` (Rank 50):** Full organization control, including protected ownership transfer, owner role assignment, and organization deletion. Every organization must retain at least one `owner` at all times.
2. **`admin` (Rank 40):** Full day-to-day business administration across staff, settings, exchange rates, future catalog/sales/subscriptions/payments/refunds, reports, and activity logs—**except** organization deletion, ownership transfer, and modifying/removing `owner` members.
3. **`manager` (Rank 30):** Operational team lead—manages customers, products, sales, subscriptions, renewals, payments/refunds, exchange rates, reports, and views operational staff lists—cannot alter organization security/currency settings, remove admins/owners, or access full governance audit logs unless granted.
4. **`staff` (Rank 20):** Frontline sales & support operator—reads organization catalog/exchange rates, creates/updates customers, sales, subscriptions, renewals, and records payments (Phase 2). Cannot manage staff, change exchange rates, alter organization settings, issue refunds, or read security activity logs.
5. **`viewer` (Rank 10):** Read-only auditor/observer—can view foundation dashboard, organization profile summary, staff directory (read-only), exchange rate ledger, and future operational/financial read views. Zero create/update/delete capabilities anywhere.

---

## 2. Canonical Resource & Action Matrix (11 Domain Resources)

Legend: `Y` = Allowed, `—` = Denied (enforced on the server).

| Resource | Action | `owner` | `admin` | `manager` | `staff` | `viewer` | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`organization`** | `read` | Y | Y | Y | Y | Y | Read active org profile |
| | `update` | Y | Y | — | — | — | Update org name, contact, logo, timezone, pre-lock base currency |
| | `delete` | Y | — | — | — | — | Owner-only destructive boundary |
| | `transfer_ownership` | Y | — | — | — | — | Owner-only governance action |
| **`members`** *(+ Better Auth `member`/`invitation`)* | `read` | Y | Y | Y | — | Y | View member roster & invitation status |
| | `invite` (`invitation:create`) | Y | Y | — | — | — | Target role rank must satisfy escalation rules (Section 3) |
| | `cancel_invitation` (`invitation:cancel`) | Y | Y | — | — | — | Cancel pending staff invitations |
| | `update_role` (`member:update`) | Y | Y | — | — | — | Subject to hierarchy & last-owner protection |
| | `remove` (`member:delete`) | Y | Y | — | — | — | Subject to hierarchy & last-owner protection |
| **`settings`** | `read` | Y | Y | Y | — | Y | View governance & currency configuration |
| | `update` | Y | Y | — | — | — | Modify org operational settings |
| | `manage_currency` | Y | Y | Y | — | — | Append new rows to `exchange_rates` ledger (`read` allowed for all 5 member roles) |
| **`activity_logs`** | `read` | Y | Y | — | — | — | View tenant security & operational audit logs |
| **`customers`** *(Phase 2)* | `read` | Y | Y | Y | Y | Y | Pre-defined in static AC for Phase 2 |
| | `create` / `update` | Y | Y | Y | Y | — | |
| | `archive` | Y | Y | Y | — | — | |
| **`products`** *(Phase 2)* | `read` | Y | Y | Y | Y | Y | Includes products & plans |
| | `create` / `update` / `archive` | Y | Y | Y | — | — | |
| **`sales`** *(Phase 2)* | `read` | Y | Y | Y | Y | Y | |
| | `create` / `update` | Y | Y | Y | Y | — | |
| | `void` | Y | Y | Y | — | — | |
| **`subscriptions`** *(Phase 2)* | `read` | Y | Y | Y | Y | Y | |
| | `create` / `update` / `pause` | Y | Y | Y | Y | — | |
| | `cancel` | Y | Y | Y | — | — | |
| **`renewals`** *(Phase 2)* | `read` | Y | Y | Y | Y | Y | |
| | `initiate` / `confirm` | Y | Y | Y | Y | — | |
| **`payments`** *(Phase 2)* | `read` | Y | Y | Y | Y | Y | |
| | `record` | Y | Y | Y | Y | — | |
| | `refund` | Y | Y | Y | — | — | Staff cannot issue refunds |
| **`reports`** *(Phase 2)* | `read` | Y | Y | Y | — | Y | |
| | `export` | Y | Y | Y | — | — | |

*(Note: Reading `exchange_rates` is permitted for all authenticated members of the organization via `organization: ["read"]` because sales/support staff and viewers need to inspect active conversion rates, while creating/appending an exchange rate requires `settings: ["manage_currency"]`—restricted to `owner`, `admin`, and `manager`.)*

---

## 3. Anti-Escalation & Ownership Protection Invariants

Even when a user holds `members: ["invite"]`, `members: ["update_role"]`, or `members: ["remove"]`, the server enforces four structural invariants before executing any mutation:

1. **No Self-Escalation or Peer-Overreach:**
   - Only an `owner` may invite a user as `owner`, promote a member to `owner`, demote another `owner`, or remove another `owner`.
   - An `admin` may only invite, assign roles to, modify, or remove members with strictly lower roles (`manager`, `staff`, `viewer`) or cancel non-owner invitations—**an `admin` cannot modify or remove an `owner` or another `admin`, nor promote anyone (including themselves) to `owner`**.
2. **Last-Owner Protection:**
   - If an organization has only **1** member with role `owner`, that member **cannot** be removed, cannot leave the organization, and cannot have their role changed away from `owner`.
3. **Server-Side Enforcement Mandatory:**
   - Every Server Action and API Route Handler resolves `{ user, session, organization, membership }` on the server and checks both the static RBAC matrix (`hasRolePermission(membership.role, resource, action)`) and the structural anti-escalation invariants above.
4. **Better Auth Internal Alignment:**
   - Because Better Auth's built-in `/organization/*` endpoints evaluate `organization` (`update`, `delete`), `member` (`create`, `update`, `delete`), and `invitation` (`create`, `cancel`), our `createAccessControl` statement registers those keys in lockstep with `members`, and our application mutations wrap/validate role-target hierarchy on the server so direct calls cannot bypass escalation checks.
