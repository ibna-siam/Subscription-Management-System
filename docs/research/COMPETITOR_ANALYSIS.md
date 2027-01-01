# Competitor Analysis

**Document Status:** Phase 0 — Final  
**Last Updated:** 2027-01-01  
**Primary Source of Truth:** [PRD.md](../../PRD.md)

---

## 1. Executive Summary

Commercial subscription billing platforms—**Chargebee**, **Stripe Billing**, **Zoho Billing** (formerly Zoho Subscriptions), and **Recurly**—are primarily engineered as **automated payment-gateway billing engines** for merchants of record who charge customer credit cards or bank mandates automatically via payment processors.

Our target product serves a distinctly different operational reality: **operations-first, multi-tenant subscription management** for digital subscription resellers, AI tool subscription sellers, entertainment subscription sellers, software license businesses, physical memberships, and recurring service businesses. These organizations frequently collect manual or out-of-band payments (bank transfers, local wallets, cash, crypto, regional gateways), track upstream provider expirations that expose no auto-renewal API, and require tight staff accountability, multi-currency financial snapshots, and proactive Telegram/Email reminder workflows.

Accordingly, this analysis extracts proven operational concepts (immutable period tracking, configurable dunning/reminder cadence, clear lifecycle states, tenant-safe RBAC) while deliberately rejecting unnecessary enterprise billing bloat and gateway lock-in.

---

## 2. Detailed Competitor Profiles

### 2.1 Chargebee

- **Primary Market:** B2B SaaS and mid-market/enterprise companies iterating on complex pricing and packaging.
- **Product Features:** Multi-attribute pricing (flat, tiered, volume, seat-based, usage-based, hybrid), add-ons, coupons, quotes, product catalog versioning, CPQ extensions, and RevRec (ASC 606 / IFRS 15).
- **Customer Management:** Account hierarchies, multiple payment methods per customer, consolidated invoicing, customer self-service portal, custom fields, and CRM sync (Salesforce/HubSpot).
- **Subscription Lifecycle:** Rich states (`future`, `in_trial`, `active`, `non_renewing`, `paused`, `cancelled`, `transferred`) with scheduled changes, proration rules, and contract terms.
- **Renewal Workflows:** Automated card/mandate charging tied to gateway tokens; "Revive" ML-powered dunning retries; manual invoicing/offline payment recording supported on higher tiers.
- **Notification Systems:** Event-driven email notifications, customizable HTML templates, webhook event stream for custom Slack/external integrations; no native Telegram Bot API channel.
- **Payment Management:** Orchestrates 40+ payment gateways (Stripe, Adyen, Braintree, PayPal, GoCardless, etc.), offline payment logging, credit notes, and refund tracking.
- **Multi-Currency:** Supports multi-currency catalogs and localized price points across currencies; enterprise multi-entity modules available for complex subsidiaries.
- **Staff Permissions:** Granular role-based permissions on standard/higher plans, audit logs, and SAML SSO on enterprise tiers.
- **Reports & Analytics:** Strong SaaS metrics suite (MRR, ARR, churn, LTV, cohort analysis) plus dedicated Chargebee RevRec module.
- **User Experience:** Feature-rich but dense; steep onboarding curve for small operational teams and non-technical resellers.
- **Pricing Models:** Offers a pay-as-you-go entry tier (~0.80% of billing volume on lower tiers) and tiered flat-fee monthly plans with revenue thresholds plus overage fees. *Note: Custom enterprise and RevRec add-on pricing cannot be verified without direct sales quotes.*
- **Limitations:** Costs escalate quickly as revenue volume grows; multi-entity management and advanced revenue recognition are gated behind upper tiers or paid add-ons; overkill for SMB resellers handling manual/local payments; assumes gateway-tokenized auto-collection rather than human-in-the-loop operational renewals.

### 2.2 Stripe Billing

- **Primary Market:** Engineering-led SaaS and software companies already processing payments natively on Stripe.
- **Product Features:** Developer-first API, flexible flat/tiered/seat/metered usage billing, checkout sessions, customer portal, coupons, tax calculation (Stripe Tax).
- **Customer Management:** API-centric customer object, saved payment methods, metadata key-value pairs, single-currency customer credit balances.
- **Subscription Lifecycle:** `incomplete`, `incomplete_expired`, `trialing`, `active`, `past_due`, `canceled`, `unpaid`, `paused`. Supports mixed-interval items only under Flexible Billing Mode (`billing_mode[type]=flexible`).
- **Renewal Workflows:** Automated invoice generation and Smart Retries powered by Stripe network data, card account updater, webhook-driven state changes (`invoice.payment_failed`, `customer.subscription.deleted`).
- **Notification Systems:** Built-in transactional billing emails (upcoming renewal, failed payment, receipt) and signed webhooks; no native Telegram delivery or flexible multi-channel reseller reminder cadence.
- **Payment Management:** Deeply integrated with Stripe Payments, bank debits, and some regional methods (note: certain local methods like iDEAL do not natively support recurring automatic pulls without SEPA Direct Debit mandates).
- **Multi-Currency:** Supports multi-currency price objects, **but** enforces **one currency per active subscription**. Changing a subscription's currency requires canceling the existing subscription and creating a new one. Customer credit balances are strictly single-currency and cannot offset invoices in other currencies.
- **Staff Permissions:** Fixed built-in account/organization-wide roles only (`Owner`, `Administrator`, `Developer`, `Analyst`, `Support Specialist`, `View Only`). No custom roles or resource-level permission scoping on standard accounts. SCIM and SAML/SSO require Enterprise agreements.
- **Reports & Analytics:** Good baseline MRR/billing dashboard; deeper SQL/custom reporting requires Stripe Sigma or Data Pipeline add-ons.
- **User Experience:** Polished, crisp developer-grade UI and world-class documentation; less tailored for day-to-day manual reseller renewal queues or follow-up call/message workflows.
- **Pricing Models:** Typically ~0.7% of billing volume on top of standard Stripe processing fees (e.g., 2.9% + $0.30). *Note: Volume-discounted Enterprise rates cannot be verified without sales quotes.*
- **Limitations:** Strong lock-in to the Stripe payment ecosystem (no multi-gateway routing/failover); **"active status" trap** where a subscription can remain `active` even after its latest invoice fails and becomes `uncollectible`, risking revenue leakage if entitlement checks rely solely on `status == active`; rigid default dunning email templates; no native custom RBAC.

### 2.3 Zoho Billing (formerly Zoho Subscriptions)

- **Primary Market:** Budget-conscious SMBs, agencies, and startups—especially those already in the Zoho ecosystem (Zoho Books, Zoho CRM).
- **Product Features:** Recurring flat/tiered/usage plans, add-ons, coupons, quotes, invoices, basic project/timesheet billing, and customer portal.
- **Customer Management:** Contact profiles with billing/shipping addresses, email preferences, statement views, and payment links.
- **Subscription Lifecycle:** `live`, `trial`, `dunning`, `unpaid`, `non_renewing`, `cancelled`, `expired`, `paused`, `future`.
- **Renewal Workflows:** Supports both auto-charge via connected gateways and offline/manual invoice reminders with configurable retry limits.
- **Notification Systems:** Customizable email templates and workflow rules/webhooks; SMS/WhatsApp integrations require extensions or third-party glue; no native Telegram Bot API integration.
- **Payment Management:** Connects to major gateways (Stripe, PayPal, Braintree, Square, GoCardless, Razorpay depending on region) plus manual offline payment recording and credit notes.
- **Multi-Currency:** Supports multi-currency invoicing and price lists, **but** the **organization's base currency is locked after setup and cannot be changed**. Historically enforces rigid single-currency-per-customer-profile mapping (requiring duplicate customer records or Zoho Books integration for complex multi-currency-per-customer workflows). Automated FX conversion can yield awkward decimal prices unless manually overridden via price lists.
- **Staff Permissions:** Role-based access tied to Zoho roles/permissions with moderate granularity.
- **Reports & Analytics:** Standard MRR, churn, ARPU, sales by plan, and receivables reports; basic revenue recognition on higher tiers.
- **User Experience:** Functional but visually dated and menu-heavy; customer portal/checkout customization is more rigid than modern competitors.
- **Pricing Models:** Highly affordable SMB tiers—paid plans (such as Premium) sit around **$79–$100/month** (annual vs. monthly billing variance) with generous caps before stepping up. *Note: Exact regional pricing tiers and Zoho One bundle discounts vary by region and cannot be uniformly verified here.*
- **Limitations:** Less polished UX; weaker global tax/compliance automation than Chargebee or Stripe Tax; rigid customer-to-currency binding; connected gateway currency support must match catalog currency or checkouts fail/force conversion.

### 2.4 Recurly

- **Primary Market:** High-volume B2C, digital media, streaming, and DTC subscription brands prioritizing involuntary churn recovery.
- **Product Features:** Catalog plans, add-ons, coupons, gift cards, usage-based add-ons via Recurly Usage API, Apple/Google/Roku app-store subscription sync on higher tiers.
- **Customer Management:** Account hierarchies, wallet management, custom fields, subscriber lifecycle timelines.
- **Subscription Lifecycle:** `active`, `canceled`, `expired`, `future`, `paused`, with clean period/invoice histories.
- **Renewal Workflows:** Industry-leading ML-driven retry orchestration, account updater, and **multi-gateway failover** on higher tiers.
- **Notification Systems:** Configurable transactional email templates (including pre-renewal and dunning notices) and webhooks; no native Telegram messaging channel.
- **Payment Management:** Broad multi-gateway orchestration, intelligent routing, fraud management (upper tiers), offline invoicing support, and refunds.
- **Multi-Currency:** Strong multi-currency plan support across global payment gateways and localized settlement.
- **Staff Permissions:** Standard team roles with enterprise SSO/SCIM options.
- **Reports & Analytics:** Strong churn recovery, subscriber growth, and cohort analytics; dedicated Recurly RevRec module available for financial compliance.
- **User Experience:** Clean operational dashboards focused on revenue recovery metrics and subscriber timelines; geared toward finance/growth teams at scale.
- **Pricing Models:** Tiered packages starting around **$249+/month** on Starter tiers plus a percentage of billing volume above included thresholds, scaling to custom enterprise contracts. *Note: Exact enterprise percentage bands and RevRec add-on pricing cannot be verified without sales quotes.*
- **Limitations:** High entry cost relative to early-stage SMBs and resellers; gateway failover and advanced fraud tooling are locked behind higher-tier plans; assumes automated card-on-file/gateway processing as the primary renewal engine.

---

## 3. Side-by-Side Comparison Matrix

| Dimension | Chargebee | Stripe Billing | Zoho Billing | Recurly | Our Product (Target MVP) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Target Fit** | B2B SaaS, complex pricing | Dev-led Stripe-native SaaS | Budget SMBs, Zoho users | High-volume B2C/media | Digital resellers, AI/software/membership ops |
| **Payment Model** | 40+ gateways + offline | Stripe-native + limited local | Multi-gateway + offline | Multi-gateway + failover | Payment-agnostic ledger (manual/offline first) |
| **Subscription Lifecycle** | Rich + scheduled changes | Flexible, "active" dunning risk | Complete SMB states | Clean B2C lifecycle | Explicit 7-state machine + grace period |
| **Renewal Engine** | Gateway auto-charge + ML | Smart Retries (Stripe) | Gateway + basic retries | Industry-leading ML + failover | Internal workflow + reminder engine (no upstream API assumption) |
| **Notifications** | Email + webhooks | Email + webhooks | Email + webhooks | Email + webhooks | Email (Resend) + **Telegram Bot API** + configurable cadence |
| **Multi-Currency** | Strong + multi-entity ($$$) | 1 currency/sub; no swap | Base locked; rigid customer | Strong multi-currency | Base currency locked on 1st tx; immutable FX snapshots per tx |
| **Staff RBAC** | Granular (higher tiers) | Fixed built-in roles only | Moderate Zoho RBAC | Standard + Enterprise SSO | 5 explicit org-scoped roles (`owner`, `admin`, `manager`, `staff`, `viewer`) |
| **Reports & Analytics** | Deep SaaS + RevRec ($$$) | Basic + Sigma add-on | Good SMB reports | Strong recovery + RevRec | Ops dashboard, MRR/active, expiry queue, currency-wise & base reports |
| **UX Quality** | Dense, steep curve | Crisp, developer-first | Functional, dated/clunky | Polished for recovery | High-signal operational SaaS UI, keyboard-friendly |
| **Entry Pricing** | ~0.80% PAYG / tiered | ~0.7% + processing fees | ~$79–$100/mo tiers | ~$249+/mo + volume | Self-hosted/SaaS modular monolith (low fixed infra) |
| **Upstream Provider Awareness** | None (assumes merchant) | None (assumes merchant) | None (assumes merchant) | None (assumes merchant) | First-class distinction: internal vs. upstream provider |

---

## 4. Concepts to Adopt vs. Deliberately Reject

### Adopt
1. **Explicit Billing Period Records (`subscription_periods`)** — Inspired by Stripe/Chargebee invoice-period discipline; each renewal creates an immutable period row rather than mutating old dates silently.
2. **Avoid the "Active Status" Revenue Trap** — Unlike Stripe's quirk where overdue/uncollectible subscriptions can appear `active`, our lifecycle separates `past_due` (within `grace_period_days`) from `active` and `expired`, making entitlement/follow-up unambiguous.
3. **Configurable Multi-Stage Reminder Cadence** — Inspired by dunning sequences in Recurly/Chargebee, adapted for human-in-the-loop outreach (`expiry_7d`, `expiry_3d`, `expiry_1d`, `expiry_today`, `post_expiry`, `payment_due`, `payment_received`, `renewal_confirmed`).
4. **Locked Base Currency with Historical FX Discipline** — Inspired by Zoho Billing's accounting guardrail, improved by allowing **multi-currency transactions per customer** while storing immutable FX snapshots (`exchange_rate_to_base`, `*_base_minor`) on every financial record.
5. **Single Currency per Active Subscription** — Adopting Stripe's simplicity constraint avoids mid-period FX ambiguity; changing currency requires a new subscription or next-cycle replacement.
6. **Role-Scoped Tenant Operations** — Addressing Stripe's rigid built-in role limitation by defining clear domain-specific permissions (`customer`, `catalog`, `sale`, `subscription`, `payment`, `refund`, `notification`, `report`, `audit`) via Better Auth `createAccessControl`.

### Deliberately Reject (for MVP)
1. **Full Multi-Gateway Orchestration / Smart ML Retries** — Premature complexity when target businesses collect manual/regional payments or sell upstream subscriptions without card-on-file tokens.
2. **ASC 606 / IFRS 15 Revenue Recognition Engines** — Enterprise accounting scope unrelated to core reseller/membership operations.
3. **Usage-Based / Metered Event Ingestion Pipelines** — High infra complexity (millions of events) not needed for fixed-duration recurring subscriptions.
4. **In-Place Subscription Currency Swapping** — Creates accounting distortion; cancel/re-create is cleaner and auditable.
5. **Assumed Third-Party Provider Auto-Renewal APIs** — Most AI/entertainment/digital providers do not offer public reseller auto-renewal APIs.

---

## 5. Unverifiable Research Items

The following commercial details are behind sales-gated quotes or region-specific pricing pages and **cannot be independently verified from public documentation**:
- Exact Chargebee Enterprise contract rates, RevRec module pricing, and multi-entity surcharges.
- Exact Recurly Enterprise volume-tier percentages, gateway failover tier cutoffs, and RevRec add-on pricing.
- Exact Stripe Enterprise custom billing volume discounts and SCIM/SSO contract minimums.
- Region-specific Zoho Billing promotional tiers and Zoho One bundle pricing variances.
