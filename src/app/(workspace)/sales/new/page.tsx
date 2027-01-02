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

export default async function NewSalePage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string; productId?: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { sales: ["create"] })) {
    redirect("/access-denied?reason=role");
  }

  const sp = await searchParams;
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
  const canCreateCustomer = hasRolePermission(ctx.membership.role, {
    customers: ["create"],
  });
  const canRecordPayment = hasRolePermission(ctx.membership.role, {
    payments: ["record"],
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/sales" className="text-xs font-medium hover:underline" style={{ color: "var(--accent-blue)" }}>
          Back to sales
        </Link>
        <h1 className="m-0 mt-1 text-2xl font-semibold">Create sale</h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Select or add a customer, choose a product and plan, and optionally
          record payment right away.
        </p>
      </div>

      <NewSaleForm
        organizationId={ctx.organization.id}
        baseCurrency={ctx.organization.baseCurrency}
        initialCustomerId={sp.customerId}
        initialProductId={sp.productId}
        canCreateCustomer={canCreateCustomer}
        canRecordPayment={canRecordPayment}
        customers={customerPage.items.map((c) => ({
          id: c.id,
          label: `${c.displayName} (${c.customerCode})`,
        }))}
        plans={plans.map((p) => ({
          id: p.plan.id,
          productId: p.plan.productId,
          productName: p.productName,
          planName: p.plan.name,
          intervalLabel:
            p.plan.intervalCount === 1
              ? p.plan.billingInterval
              : `${p.plan.intervalCount} ${p.plan.billingInterval}s`,
          currency: p.plan.currency,
          priceMinor: p.plan.priceMinor.toString(),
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
