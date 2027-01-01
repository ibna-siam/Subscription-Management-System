# UI/UX Research & Design Principles

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

> *Note: This document defines UX patterns, information architecture, and interface guidelines only. No UI code or components are created during Phase 0.*

---

## 1. Design Philosophy (Anti-"AI Slop" Guidelines)

Subscription management is a **daily operational tool** for business owners and support staff checking dozens or hundreds of renewals, payments, and expiries per day. Generic AI-generated dashboards—characterized by glowing gradients, oversized glassmorphic KPI cards, gratuitous charts, bloated whitespace, and rainbow status pills—actively slow down operators.

**Guiding Principles:**
1. **High-Signal Operational Density:** Prioritize scannable tables, crisp alignment, and immediate next actions ("Record Payment", "Renew", "Send Reminder") over decorative cards.
2. **Restrained Neutral Palette + Semantic Status:** Neutral slate/zinc surfaces with crisp 1px borders; **one** calm primary brand accent for interactive CTAs; muted semantic tones reserved exclusively for state (`active` = muted emerald, `past_due`/expiring soon = amber, `expired`/`failed` = rose, `paused`/`draft` = neutral slate, `canceled` = muted gray).
3. **Typography & Tabular Numerals:** Clean sans-serif UI font (e.g., Inter or Geist) paired with mandatory `font-variant-numeric: tabular-nums` on **every** monetary value, exchange rate, quantity, date, and countdown column so figures align vertically.
4. **Honest Multi-Currency Presentation:** Always show the ISO currency code or unambiguous symbol (`$120.00 USD`, `৳14,400.00 BDT`) plus a subtle secondary base-currency equivalent when `currency != org.base_currency`. Never silently sum mixed currencies without labeling the base conversion snapshot.
5. **Keyboard & Speed First:** Support fast search (`/` or `Cmd+K`), clear focus rings, predictable tab order, sticky table headers, and compact slide-over drawers for inspecting records without losing table filter/scroll context.
6. **Zero Fake Precision or Clutter:** Every chart must answer an operational question; if a metric is empty on a new organization, show a helpful guided empty state rather than fake placeholder waves.

---

## 2. Information Architecture & Navigation Shell

**Primary Shell:** Fixed collapsible left sidebar (240px desktop, drawer on mobile) + slim top bar (56px).

- **Sidebar Top:** Active **Organization Switcher** (shows org name, role badge, base currency tag; switches active tenant context).
- **Primary Navigation Groups:**
  - *Operations:* Dashboard, Subscriptions, Renewals, Customers
  - *Commerce:* Sales, Payments & Refunds, Catalog (Products & Plans)
  - *Engagement & Insights:* Notifications, Reports
  - *Workspace (Role-gated):* Staff & Roles, Exchange Rates, Settings, Activity Logs
- **Top Bar:** Global quick search (`Customers, Sales, Subscriptions...`), quick "+ New Sale" button (role-gated), current user menu (Profile, Theme, Sign Out).

---

## 3. Screen-by-Screen UX Specifications (10 Core Screens)

### 3.1 Dashboard
- **Purpose:** Instant morning triage—what needs attention today, and how is revenue tracking?
- **Layout:**
  - *Top Row (4 compact metric tiles, no decorative icons overload):* Active Subscriptions, Expiring in 7 Days (clickable to filtered list), Past Due / Unpaid (amount in base currency), Monthly Collected Revenue (base currency snapshot + period comparison).
  - *Primary Focus Split:*
    - Left (65%): **Urgent Renewal Queue** table (next 10 expiring/past-due items with customer, product/plan, expiry countdown, balance, quick actions: `Record Payment`, `Renew`, `Remind`).
    - Right (35%): **Recent Activity & Delivery Alerts** (recent payments, failed email/Telegram deliveries needing retry/fix).
  - *Secondary Row:* Compact 6-month collected revenue bar chart (base currency) + active subscriptions by product breakdown.

### 3.2 Customer Tables
- **Purpose:** Fast lookup, contact verification, and lifetime subscription view.
- **Columns:** Name (link to detail drawer/page), Primary Email/Phone, Telegram Status (`Linked` / `Unlinked` / `Blocked` dot indicator), Active Subs count, Total Spent (base currency), Last Payment Date, Actions.
- **Controls:** Search by name/email/phone, filters (`Has Active`, `Has Past Due`, `Telegram Linked`, `Archived`).
- **Detail View:** Tabbed layout—Overview (contact info + Generate Telegram Link button), Subscriptions, Sales & Payments, Notifications sent, Activity.

### 3.3 Product & Plan Management
- **Purpose:** Clean catalog hierarchy without forcing users into separate disconnected pages.
- **Layout:** Master list of Products (grouped or filtered by `product_type`, `fulfillment_mode`, `Active/Archived`) with expandable nested **Plans** showing interval (`1 month`, `1 year`), default currency & price, grace period days, default renewal mode (`Manual` / `Automated Workflow`), and active subscriber count.
- **UX Guardrail:** Archiving a product/plan explains clearly that existing subscriptions remain intact, while new sales cannot select it.

### 3.4 Sales Forms
- **Purpose:** Error-proof creation of subscription sales with instant multi-currency clarity.
- **Layout:** Two-column desktop layout—left: structured form (Customer selector with inline "+ Quick Create", Line Items table referencing active Plans, quantity/unit price override/discount, Tax, Notes); right: sticky **Order Summary** card.
- **FX UX:** Changing transaction currency away from `org.base_currency` automatically reveals an **Exchange Rate Snapshot** block showing the latest stored rate, its `effective_at` date, an optional "Use custom rate (appends new history row)" toggle, and live converted base-currency total.
- **Submission Actions:** `Save as Draft`, `Create Sale (Pending Payment)`, or `Create & Record Payment` (streamlined single flow for immediate cash/wallet sales).

### 3.5 Subscription Management
- **Purpose:** Primary operational workspace for tracking every active, pending, past-due, paused, expired, and canceled subscription.
- **Saved Views / Tabs:** `All`, `Active`, `Expiring Soon` *(dynamic query badge)*, `Past Due`, `Pending Payment`, `Paused`, `Expired`, `Canceled`.
- **Columns:** Customer, Product / Plan, Status Badge, Renewal Mode (`Manual` / `Auto-Workflow`), Current Period (`Start -> End`), Days Remaining / Overdue (tabular monospace), Amount (native + subtle base), Fulfillment Badge (when applicable), Quick Actions.
- **Detail Drawer/Page:** Lifecycle state timeline, `subscription_periods` history table (immutable periods with period number, dates, price, FX snapshot), linked `renewal_events`, linked `payments`/`refunds`, pause/resume/cancel controls, and explicit `Upstream action required` indicator for reseller items.

### 3.6 Renewal Calendar / Queue
- **Purpose:** Operational planning for upcoming renewals—combining a structured **Renewal Queue** (default, actionable list) and a **Calendar View** (toggle for visual weekly/monthly workload spotting).
- **Queue View:** Grouped buckets (`Overdue / Past Due`, `Due Today`, `Next 3 Days`, `Next 7 Days`, `Next 30 Days`), bulk reminder action (with confirmation modal showing exact channel counts), inline follow-up note capture.
- **Calendar View:** Minimalist monthly/weekly grid displaying renewal counts and total expected value (base currency) per day; clicking any day opens the filtered list in a side drawer—avoiding cramped overflowing chips inside calendar cells.

### 3.7 Payment Management (Payments & Refunds)
- **Purpose:** Auditable financial ledger.
- **Tabs:** `Payments`, `Refunds`, `Unpaid / Partial Sales`.
- **Columns:** Date (`paid_at`), Reference Code, Customer, Linked Sale/Subscription, Method, Native Amount (`currency`), FX Rate Snapshot, Base Equivalent (`org.base_currency`), Status (`Recorded`, `Partially Refunded`, `Refunded`).
- **Refund Modal:** Shows remaining refundable amount, prevents overpayment inline, includes FX rate display, and explicitly asks: *"Also cancel associated subscription?"* (unchecked by default for partial refunds).

### 3.8 Notification Center
- **Purpose:** Control delivery rules AND debug failed deliveries immediately.
- **Tabs:**
  - `Delivery Log`: Filterable outbox table (`All`, `Queued`, `Sent`, `Delivered`, `Delayed`, `Bounced`, `Failed`, `Dead Letter`), showing event type, channel (Email/Telegram), recipient, provider error message, attempts, and manual **Retry** button.
  - `Rules & Timings`: Clean matrix of the 8 events (`expiry_7d`, `expiry_3d`, `expiry_1d`, `expiry_today`, `post_expiry`, `payment_received`, `renewal_confirmed`, `payment_due`) with editable day offset, Email toggle, Telegram toggle, and Preview/Edit template drawer with variable insertion chips.
  - `Channel Setup`: Resend sender configuration & Telegram Bot deep-link/connection instructions with masked credentials and a "Send Test" button.

### 3.9 Staff Management & RBAC
- **Purpose:** Simple, auditable team access inside the tenant.
- **Layout:** Active Members table (Name, Email, Role dropdown, Joined Date, Remove/Deactivate) + Pending Invitations table (`Invite Member` modal specifying email + role) + read-only **Role Permissions Matrix** modal/tab clearly explaining what `owner`, `admin`, `manager`, `staff`, and `viewer` can do across all 11 domains.

### 3.10 Reports
- **Purpose:** Accurate, immutable financial and operational visibility without spreadsheet chaos.
- **Core Reports (MVP):**
  1. Revenue Summary (Collected, Refunded, Net) — toggleable between **Base Currency Consolidated** and **Currency-Wise Breakdown** (native amounts, never mixed).
  2. Active Subscriptions & Normalized MRR (base currency snapshot, explicitly documenting normalization of weekly/yearly intervals).
  3. Upcoming Renewal Forecast (7 / 30 / 90 days expected renewals).
  4. Churn, Cancellations & Expirations by Period/Product.
  5. Outstanding / Partial Balances Aging.
- **Controls:** Date range picker, currency filter, product filter, and **CSV Export** (preserving raw integer/decimal amounts and currency codes cleanly).

---

## 4. States, Responsiveness & Accessibility

- **Loading States:** Table row skeletons matching real column proportions—no jarring full-page spinners.
- **Empty States:** Concise explanation + single primary CTA (e.g., *"No products yet — create your first product and plan to start recording sales"*).
- **Error States:** Actionable, non-technical error messages with retry control; server errors display a correlation ID for support.
- **Responsive Strategy:** Desktop-first operational layout (`>= 1024px` optimized for wide tables); tablet collapses sidebar; mobile renders stacked summary cards for quick follow-up/payment checks while allowing horizontal scroll on dense financial tables with sticky first column.
- **Accessibility (WCAG 2.1 AA Baseline):** Color contrast >= 4.5:1 for text/badges, status indicators always pair **text + color** (never color alone), semantic HTML (`<table>`, `<th scope="col">`, `<dialog>`), visible keyboard focus outlines, and `aria-live` polite toast announcements for async mutations.
