import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { isCredentialVaultConfigured } from "@/lib/credential-vault";
import { listPlansForTenant, listProductsForTenant } from "@/modules/catalog/service";
import { formatMoneyDisplay } from "@/modules/currency";
import { listActiveFinancialAccountsSafe } from "@/modules/finance/ledger";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listDigitalAccountsForTenant } from "@/modules/resources/service";
import { AccountsClient } from "./accounts-client";

export const metadata: Metadata = {
  title: "Digital Accounts",
};

export default async function DigitalAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const ctx = await requireTenantContext({
    permissions: { resources: ["read"] },
  });
  const params = await searchParams;

  const [accounts, products, plans, financialAccounts] = await Promise.all([
    listDigitalAccountsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      search: params.q,
      status: params.status,
    }),
    listProductsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
    listPlansForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
    listActiveFinancialAccountsSafe(ctx.organization.id, getDb()),
  ]);

  return (
    <AccountsClient
      accounts={accounts.map((a) => ({
        id: a.id,
        label: a.label,
        accountIdentifier: a.accountIdentifier,
        providerName: a.providerName,
        productName: a.productName,
        planName: a.planName,
        status: a.status,
        seatCapacity: a.seatCapacity,
        occupiedSeats: a.occupiedSeats,
        hasCredentials: Boolean(a.hasCredentials),
        expiresAt: a.expiresAt?.toISOString().slice(0, 10) ?? null,
      }))}
      products={products.map((p) => ({ id: p.id, name: p.name }))}
      plans={plans.map((pl) => ({
        id: pl.plan.id,
        name: pl.plan.name,
        productId: pl.plan.productId,
      }))}
      canCreate={hasRolePermission(ctx.membership.role, { resources: ["create"] })}
      vaultConfigured={isCredentialVaultConfigured()}
      initialSearch={params.q ?? ""}
      initialStatus={params.status ?? ""}
      baseCurrency={ctx.organization.baseCurrency}
      financialAccounts={financialAccounts.map((a) => ({
        id: a.id,
        currency: a.currency,
        label: `${a.name} (${a.accountType.toUpperCase()} — ${formatMoneyDisplay(a.currentBalanceMinor, a.currency)})`,
      }))}
    />
  );
}
