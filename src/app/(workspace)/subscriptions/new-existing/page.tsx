import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertBanner } from "@/components/ui/alert-banner";
import { listPlansForTenant, listProductsForTenant } from "@/modules/catalog/service";
import {
  formatMinorUnitsToMajorString,
  listSupportedCurrencies,
} from "@/modules/currency";
import { listCustomersForTenant } from "@/modules/customers/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listDigitalAccountsForTenant } from "@/modules/resources/service";
import { checkPhase16TablesAvailable } from "@/modules/subscriptions/onboarding-service";
import { NewExistingSubscriptionForm } from "./new-existing-form";

export const metadata: Metadata = {
  title: "Add Existing Subscription",
};

export default async function NewExistingSubscriptionPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { subscriptions: ["create"] })) {
    redirect("/access-denied?reason=role");
  }

  const tablesReady = await checkPhase16TablesAvailable();
  if (!tablesReady) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <Link
            href="/subscriptions"
            className="text-xs font-medium hover:underline"
            style={{ color: "var(--accent-blue)" }}
          >
            Back to subscriptions
          </Link>
          <h1 className="m-0 mt-1 text-2xl font-semibold">
            Add Existing Subscription
          </h1>
        </div>
        <AlertBanner
          tone="warning"
          title="Database migration required before adding existing subscriptions"
        >
          Apply migration <code>drizzle/0006_clean_green_goblin.sql</code> and
          its companion RLS policies (<code>drizzle/manual/0006_phase16_rls.sql</code>)
          to enable historical subscription onboarding and renewal date adjustment
          tracking.
        </AlertBanner>
      </div>
    );
  }

  const canAllocateResources = hasRolePermission(ctx.membership.role, {
    resources: ["allocate"],
  });

  const [customerPage, productRows, planRows, accountRows] = await Promise.all([
    listCustomersForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      status: "active",
      pageSize: 100,
    }),
    listProductsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      status: "active",
    }),
    listPlansForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      includeInactive: false,
    }),
    canAllocateResources
      ? listDigitalAccountsForTenant({
          organizationId: ctx.organization.id,
          actorRole: ctx.membership.role,
        })
      : Promise.resolve([]),
  ]);

  const currencies = listSupportedCurrencies({ includeExtended: true });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link
          href="/subscriptions"
          className="text-xs font-medium hover:underline"
          style={{ color: "var(--accent-blue)" }}
        >
          Back to subscriptions
        </Link>
        <h1 className="m-0 mt-1 text-2xl font-semibold">
          Add Existing Subscription
        </h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Onboard a subscription that was already sold outside this system while
          preserving its original sale date, current billing cycle, exact renewal
          date, and financial integrity.
        </p>
      </div>

      <AlertBanner tone="info" title="How dates & balances work">
        <strong>Original Sale Date</strong> is when you sold the subscription;{" "}
        <strong>Current Period Start</strong> is when the active cycle began;{" "}
        <strong>Current Renewal Date</strong> is the exact next renewal date
        (preserved as entered, never recalculated from today). Historical sales do
        not double-count current revenue or create fake cash receipts, while any
        unpaid balance remains collectible.
      </AlertBanner>

      <NewExistingSubscriptionForm
        organizationId={ctx.organization.id}
        baseCurrency={ctx.organization.baseCurrency}
        customers={customerPage.items.map((c) => ({
          id: c.id,
          label: `${c.displayName} (${c.customerCode})`,
        }))}
        products={productRows.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
        }))}
        plans={planRows.map((p) => ({
          id: p.plan.id,
          productId: p.plan.productId,
          name: p.plan.name,
          currency: p.plan.currency,
          priceMajor: formatMinorUnitsToMajorString(
            p.plan.priceMinor,
            p.plan.currency,
          ),
          durationLabel:
            p.plan.intervalCount === 1
              ? `1 ${p.plan.billingInterval}`
              : `${p.plan.intervalCount} ${p.plan.billingInterval}s`,
        }))}
        digitalAccounts={accountRows
          .filter(
            (a) =>
              a.status !== "suspended" &&
              a.status !== "expired" &&
              a.status !== "archived" &&
              a.occupiedSeats < a.seatCapacity,
          )
          .map((a) => ({
            id: a.id,
            productId: a.productId,
            label: `${a.label} (${a.occupiedSeats}/${a.seatCapacity} seats used)`,
          }))}
        currencies={currencies}
        canAllocateResources={canAllocateResources}
      />
    </div>
  );
}
