import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listPlansForTenant } from "@/modules/catalog/service";
import {
  formatMinorUnitsToMajorString,
  listSupportedCurrencies,
} from "@/modules/currency";
import { listCustomersForTenant } from "@/modules/customers/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { NewSaleForm } from "./new-sale-form";

export const metadata: Metadata = {
  title: "New Sale",
};

export default async function NewSalePage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { sales: ["create"] })) {
    redirect("/access-denied?reason=role");
  }

  const [customerPage, plans] = await Promise.all([
    listCustomersForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      status: "active",
      pageSize: 100,
    }),
    listPlansForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      includeInactive: false,
    }),
  ]);

  const currencies = listSupportedCurrencies({ includeExtended: true });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/sales" className="text-xs font-medium hover:underline" style={{ color: "var(--accent-blue)" }}>
          Back to sales
        </Link>
        <h1 className="m-0 mt-1 text-2xl font-semibold">Create sale</h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Posting your first sale locks the organization base currency (
          {ctx.organization.baseCurrency}) permanently.
        </p>
      </div>

      <NewSaleForm
        organizationId={ctx.organization.id}
        baseCurrency={ctx.organization.baseCurrency}
        customers={customerPage.items.map((c) => ({
          id: c.id,
          label: `${c.displayName} (${c.customerCode})`,
        }))}
        plans={plans.map((p) => ({
          id: p.plan.id,
          label: `${p.productName} — ${p.plan.name}`,
          currency: p.plan.currency,
          priceMajor: formatMinorUnitsToMajorString(
            p.plan.priceMinor,
            p.plan.currency,
          ),
        }))}
        currencies={currencies}
      />
    </div>
  );
}
