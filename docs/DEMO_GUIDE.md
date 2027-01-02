# Demo Environment Guide (`Subscription Business Demo`)

**Important:** Demo data is strictly isolated to the `Subscription Business Demo` organization (`org_demo_sandbox_001` / `subscription-business-demo`) on **Neon `staging` (`br-shiny-boat-br5t169v`)**. Never seed demo records into production `main`.

---

## 1. Accessing the Demo Environment

### Option A: Local App (Connected to Neon `staging`)
```powershell
npm.cmd run dev
```
Sign in at `http://localhost:3000/login` using the staging demo owner account:
- **Email:** `demo@staging.local`
- **Password:** `Demo@123456`
- Use the **Organization Switcher** in the sidebar to switch between `Demo Workspace` and `Subscription Business Demo`.

### Option B: Instant UI Preview (No Login / No DB Writes)
- Open `http://localhost:3000/preview` (development-only; returns HTTP `404` in production).

---

## 2. Demo Role Accounts (Seeded in `Subscription Business Demo`)

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| **Owner** | `demo@staging.local` | Full control, BYOK integration management, credential reveal, RBAC |
| **Admin** | `admin@demo.staging.local` | Business administration, BYOK integrations, credential reveal, audit logs |
| **Manager** | `manager@demo.staging.local` | Catalog, sales, procurement, inventory, refunds, reports (no credential reveal) |
| **Staff** | `staff@demo.staging.local` | Customers, sales, renewals, payments, seat allocation, stock receiving |
| **Viewer** | `viewer@demo.staging.local` | Read-only access across operational views and reports |

---

## 3. What Is Seeded by `seedDemoEnvironment()`

Source: `src/modules/demo/seed-demo.ts` (100% idempotent — safe to run repeatedly).

- **12 Demo Products** (each with Monthly & Yearly plans in `USD`):
  - **8 Digital:** Netflix Premium, Spotify Premium, YouTube Premium, ChatGPT Plus, Claude Pro, Google Gemini Advanced, Microsoft 365 Personal, Canva Pro
  - **4 Physical:** Monthly Coffee Box, Premium Tea Subscription, Monthly Skincare Box, Fitness Supplement Box
- **12 Fictional Customers:** Active, new, pending payment, overdue, expired, multi-subscription, refund history, upcoming renewal.
- **Sales, Payments & Refunds:** Fully paid, partially paid, pending, multi-method (`card`, `bank_transfer`), and partial cancellation refund using pure `BigInt` minor units.
- **Subscriptions:** Covers `active`, `pending_payment`, `past_due`, `expired`, `paused`, `canceled`, plus upcoming renewal (`renewal_events`) and immutable `subscription_periods`.
- **Digital Accounts:** Multi-seat partially allocated (with synthetic AES-256-GCM encrypted credentials), fully allocated expiring soon, available standby, and suspended.
- **Physical Inventory:** `in_stock` (24), `low_stock` (4), `out_of_stock` (0) plus `stock_movements` history.
- **4 Suppliers & Procurement:** 4 fictional suppliers, received PO with partial supplier payment (`DEMO-PO-001` / `DEMO-SP-001`).
- **Simulated BYOK Integrations:** `resend` and `telegram` marked `status: "demo"` and `isDemoSimulated: true` — **never call real external APIs**.
- **Sample Delivery History:** Simulated email & Telegram rows marked `skipped` with explicit demo notice.

---

## 4. Safe Demo Reset

`resetDemoOrganizationData()` in `src/modules/demo/seed-demo.ts` deletes records strictly in reverse FK dependency order **scoped exclusively to `organization_id = 'org_demo_sandbox_001'`**. Other organizations are never affected (verified in `tests/integration/phase8-byok-and-demo.test.ts`).
