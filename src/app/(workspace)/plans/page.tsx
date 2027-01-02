import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatDurationLabel,
  listPlansForTenant,
  listProductsForTenant,
} from "@/modules/catalog/service";
import {
  formatMinorUnitsToMajorString,
  formatMoneyDisplay,
  listSupportedCurrencies,
} from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { CreatePlanForm, PlanRowActions } from "./plans-client";

export const metadata: Metadata = {
  title: "Subscription Plans",
};

export default async function PlansPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { products: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const [plans, products] = await Promise.all([
    listPlansForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      includeInactive: true,
    }),
    listProductsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      status: "active",
    }),
  ]);

  const canCreate = hasRolePermission(ctx.membership.role, {
    products: ["create"],
  });
  const canUpdate = hasRolePermission(ctx.membership.role, {
    products: ["update"],
  });
  const canArchive = hasRolePermission(ctx.membership.role, {
    products: ["archive"],
  });
  const currencies = listSupportedCurrencies({ includeExtended: true });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Subscription plans</h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Configure billing intervals (1/3/6/12 months or custom day durations),
          currencies, and grace periods. Price edits only apply to future sales.
        </p>
      </div>

      {canCreate ? (
        <CreatePlanForm
          organizationId={ctx.organization.id}
          defaultCurrency={ctx.organization.baseCurrency}
          products={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku }))}
          currencies={currencies}
        />
      ) : null}

      {plans.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No subscription plans configured yet.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Subscription plans">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Plan</th>
                <th scope="col">Duration</th>
                <th scope="col">Price</th>
                <th scope="col">Grace days</th>
                <th scope="col">Renewal mode</th>
                <th scope="col">Status</th>
                {canUpdate || canArchive ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {plans.map((row) => (
                <tr key={row.plan.id}>
                  <td>
                    <Link
                      href={`/products/${row.plan.productId}`}
                      className="text-sm font-medium hover:underline"
                      style={{ color: "var(--accent-blue)" }}
                    >
                      {row.productName}
                    </Link>
                  </td>
                  <th scope="row" className="font-semibold">{row.plan.name}</th>
                  <td className="text-xs">
                    {formatDurationLabel(
                      row.plan.billingInterval,
                      row.plan.intervalCount,
                    )}
                  </td>
                  <td className="font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(row.plan.priceMinor, row.plan.currency)}
                  </td>
                  <td className="tabular-nums text-xs">
                    {row.plan.defaultGracePeriodDays}
                  </td>
                  <td className="text-xs">
                    {row.plan.defaultRenewalMode.replace(/_/g, " ")}
                  </td>
                  <td>
                    <StatusBadge
                      status={row.plan.isActive ? "active" : "archived"}
                    />
                  </td>
                  {canUpdate || canArchive ? (
                    <td>
                      <PlanRowActions
                        organizationId={ctx.organization.id}
                        currencies={currencies}
                        plan={{
                          id: row.plan.id,
                          productId: row.plan.productId,
                          name: row.plan.name,
                          billingInterval: row.plan.billingInterval,
                          intervalCount: row.plan.intervalCount,
                          currency: row.plan.currency,
                          priceMajor: formatMinorUnitsToMajorString(
                            row.plan.priceMinor,
                            row.plan.currency,
                          ),
                          defaultGracePeriodDays: row.plan.defaultGracePeriodDays,
                          defaultRenewalMode: row.plan.defaultRenewalMode,
                          isActive: row.plan.isActive,
                        }}
                        canUpdate={canUpdate}
                        canArchive={canArchive}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
