# Reverse Engineering & Domain Operations Findings

**Document Status:** Phase 1 — Final  
**Date:** 2027-01-01  
**Scope Guardrail:** Research informs domain fidelity and UI ergonomics without expanding Phase 1 implementation beyond platform foundation, auth, organizations, 5-role RBAC, multi-currency foundation, exchange rate ledger, and activity logs.

---

## 1. Investigation Context & REA Session Provenance

Following the project's **Reverse Engineer Anything (`rea`)** workflow policy:
1. Inspected live `rea` MCP server readiness via `binary_session({})` (`rea-agents@7.0.0`, protocol `2026-07-28`, 274 MCP tools advertised).
2. Reviewed available `guided_workflows` (`investigate_feature`, `compare_application_versions`, `verify_reconstruction`, `audit_residual_unknowns`, etc.) and `search_guidance` for web/capture evidence discipline.
3. Because competitor SaaS platforms (Chargebee, Stripe Billing, Zoho Billing, Recurly, WHMCS, Pax8) are proprietary hosted third-party services rather than user-owned binaries or authorized local CDP targets, **no unauthorized probing, authentication bypass, or scraping was performed**. Public documentation, published schemas, and documented UI workflows were analyzed instead.
4. Recorded residual operational unknowns in the `rea` registry via `record_unknown`:
   - `unk_13eaee4aedbebcd033a11b1ffc882ba4aec9a712cffc9a9be28fc93a15071bca` (`competitor-billing-internals` — default offline manual-invoice renewal period re-anchoring across Chargebee/Zoho/Recurly when no gateway token exists; mutation evidence `ev_c41bd6b68f9290dbb61dc5b9db56f383d09912df3bfcc2f818aaa7b04de1c70d`).
   - `unk_fcd0aa3d835cf5ea1ce5c17e510339f2f61f7372d3a59345fc84b77ceff6fc46` (`neon-rls-pooling` — transaction-mode PgBouncer `SET LOCAL` isolation validation under high concurrency before Phase 2 RLS enablement; mutation evidence `ev_36e8bf1ad382e4d75c131385ab99cc6df924fb590ba457843672b18d4a937716`).

Every conclusion below is explicitly categorized as **Verified Finding**, **Reasonable Recommendation**, or **Unverified Assumption**.

---

## 2. Subscription Reseller Operations (Area A)

### Verified Findings
- **Decoupled Commercial vs. Provisioning Lifecycle:** Cloud/software reseller ecosystems (such as WHMCS, Pax8, and manual digital resellers) strictly separate *commercial billing state* (invoice paid, term active) from *fulfillment/provisioning state* (seat assigned, license delivered, upstream vendor term extended). When payments clear offline (wire, mobile wallet, cash), upstream vendor accounts do not extend automatically unless a formal distributor API exists.
- **Grace Period Buffer Against Upstream Suspension:** Resellers routinely maintain an internal `past_due` / grace buffer so operators can follow up with customers before revoking seat assignments or canceling upstream seats.
- **Co-Termination vs. Anniversary Renewals:** Multi-seat and add-on resellers distinguish between independent anniversary periods and co-terminated renewals.
- **Human-in-the-Loop Renewal Queues:** Manual renewal operations rely on advance notice windows (30/15/7/3/1 days), draft renewal orders, custom price overrides, offline payment reference verification, and explicit operator sign-off.

### Reasonable Recommendations (For Phase 2 Alignment; No Phase 1 Scope Expansion)
- Preserve `fulfillment_status` (`pending` vs. `fulfilled`) and `upstream_action_required` independently of financial `subscriptions.status` in Phase 2.
- Keep organization-level timezone and `base_currency` mandatory during Phase 1 onboarding because every downstream expiry bucket and renewal valuation depends on them.
- Never store plaintext third-party upstream account passwords in notes, metadata, or audit logs.

### Unverified Assumptions
- Exact distribution of preferred offline payment methods (bKash/Nagad vs. bank transfer vs. card link) across initial pilot tenants remains unverified until pilot onboarding.

---

## 3. Subscription Business Data Models (Area B)

### Verified Findings
- **Organization Governance Attributes:** Multi-tenant billing platforms anchor every workspace on an immutable tenant ID, unique URL slug, display name, business contact details (billing/support email, phone, address), IANA timezone, and ISO 4217 base currency (locked once financial postings exist, as in Zoho Billing).
- **Currency Exponents Matter:** ISO 4217 defines non-uniform minor units—e.g., `JPY` (0 decimals), `BDT`/`USD`/`EUR`/`GBP`/`INR` (2 decimals), and `KWD`/`BHD`/`OMR` (3 decimals). Assuming `* 100` corrupts zero-decimal and three-decimal currencies.
- **Append-Only Financial & FX History:** Editing historical exchange rates or mutating posted payment rows invalidates prior period closes; platforms preserve auditability through append-only rate tables (`effective_at` descending lookup) and reversal/refund entries.
- **Audit Metadata Requirements:** Enterprise audit trails record `actor_user_id`, `organization_id`, `action`, `entity_type`, `entity_id`, request `correlation_id`, timestamp, and redacted structured change metadata.

### Reasonable Recommendations
- Implement ISO 4217 currency metadata with explicit minor-unit exponents (`0`, `2`, `3`) and `bigint` minor-unit math in Phase 1 (`src/modules/currency`).
- Enforce append-only semantics on `exchange_rates` and `activity_logs` at both the repository API boundary (no update/delete methods exposed) and database constraint level (`CHECK (rate > 0)`, `CHECK (base_currency <> quote_currency)`).

### Unverified Assumptions
- Whether future tenants require automated daily ECB/OpenExchangeRates FX feeds (`unk`: deferred to Phase 3; Phase 1 uses audited manual rate entries with `rate_source`).

---

## 4. Competitor Workflow Research (Area C)

### Verified Findings
- **Stripe Billing:** Cleanest developer model and webhook/event log inspection, **but** built-in dashboard RBAC uses fixed account-wide roles (`Owner`, `Administrator`, `Developer`, `Analyst`, `Support Specialist`, `View Only`) without middle-management reseller tiers (`manager` vs. `staff`), and active subscriptions cannot swap currencies in place.
- **Chargebee:** Strong B2B catalog and renewal rules, **but** high configuration cognitive load for small operational teams.
- **Zoho Billing:** Strong SMB fit and strict base-currency lock after setup, **but** rigid customer-to-single-currency coupling complicates resellers selling USD AI tools and local-currency memberships to the same client.
- **Recurly:** Strong dunning recovery focus, **but** centered on automated card-on-file retries rather than manual follow-up queues and Telegram messaging.

### Reasonable Recommendations
- Implement our 5-role RBAC model (`owner`, `admin`, `manager`, `staff`, `viewer`) via Better Auth `createAccessControl` in Phase 1 so operational duties (`manager` vs. `staff` vs. `viewer`) are enforced server-side from Day 1.
- Enforce Zoho's base-currency lock rule once the first financial transaction posts, while avoiding Zoho's single-currency-per-customer restriction when Phase 2 introduces `customers` and `sales`.

### Unverified Assumptions
- Default offline renewal anchor behavior inside closed vendor sandboxes (`unk_13eaee4aedbebcd033a11b1ffc882ba4aec9a712cffc9a9be28fc93a15071bca`).

---

## 5. UI/UX Reverse Engineering & Anti-Slop Rules (Area D)

### Verified Findings (Competitor UI + Global Design Intelligence `unslop-anything` & `modern-web-guidance`)
- **3-Layer Operational Hierarchy:** Leading billing tools structure workspaces into (L1) concise factual workspace/status context, (L2) immediate operational tasks/queues, and (L3) filterable, paginated tabular ledgers.
- **Anti-Slop Web Floor (`unslop-anything`):**
  - Never show invented statistics, fake sparklines, placeholder `$123,456` revenue, or decorative charts when Phase 1 has zero sales/subscriptions (`invented-stat` / `placeholder-content`).
  - Use real `<button>` for actions and `<a href>` / Next.js `<Link>` for navigation (`clickable-div`), visible `:focus-visible` outlines (`focus-removed`), explicit `<label htmlFor>` on every input (`placeholder-label`), `prefers-reduced-motion: reduce` support, and URL-backed filters/pagination where users share or navigate back.
  - Avoid purple/indigo AI gradients (`slop-gradient`, `default-accent`), glowing shadows, sparkle icons, icon-in-tinted-square rows (`icon-tile`), tracked-caps filler eyebrows, and vague `"Oops! Something went wrong"` copy (`oops-error`).
  - Use `tabular-nums` (`font-variant-numeric: tabular-nums`) on every rate, currency exponent, timestamp, and count column.

### Reasonable Recommendations (Applied Directly to Phase 1 UI)
- **Honest Phase 1 Foundation Dashboard:** Display real, live tenant governance facts only—active organization profile, base currency & lock status, timezone, current user's verified role badge, active member count, pending invitation count, recorded exchange rate pairs count, recent real activity log entries, and direct setup actions (Invite Staff, Record Exchange Rate, Review Settings). Zero fake MRR or dummy customer charts.
- **Palette & Typography:** Restrained slate/stone neutral surfaces with a deep forest/teal-slate operational accent (`#0f766e` / `#115e59`), high-contrast semantic badges paired with text labels, crisp 1px borders, and dense scannable tables.
