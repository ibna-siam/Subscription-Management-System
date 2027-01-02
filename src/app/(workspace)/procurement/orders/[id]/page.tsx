import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { NotFoundError } from "@/lib/errors";
import { formatMoneyDisplay } from "@/modules/currency";
import { listActiveFinancialAccountsSafe } from "@/modules/finance/ledger";
import { requireTenantContext } from "@/modules/organizations/context";
import { getPurchaseOrderDetailForTenant } from "@/modules/procurement/service";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { OrderDetailClient } from "./order-detail-client";

export const metadata: Metadata = {
  title: "Purchase Order Detail",
};

export default async function PurchaseOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireTenantContext({
    permissions: { procurement: ["read"] },
  });
  const { id } = await params;

  let detail;
  try {
    detail = await getPurchaseOrderDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      purchaseOrderId: id,
    });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const po = detail.header.po;
  const financialAccounts = await listActiveFinancialAccountsSafe(
    ctx.organization.id,
    getDb(),
  );
  const matchingAccounts = financialAccounts
    .filter((a) => a.currency === po.currency)
    .map((a) => ({
      id: a.id,
      label: `${a.name} (${a.accountType.toUpperCase()} — ${formatMoneyDisplay(a.currentBalanceMinor, a.currency)})`,
    }));
  return (
    <OrderDetailClient
      financialAccounts={matchingAccounts}
      po={{
        id: po.id,
        poNumber: po.poNumber,
        supplierName: detail.header.supplierName,
        status: po.status,
        currency: po.currency,
        totalDisplay: formatMoneyDisplay(po.totalMinor, po.currency),
        paidDisplay: formatMoneyDisplay(po.paidMinor, po.currency),
        outstandingMinor: (po.totalMinor - po.paidMinor).toString(),
        outstandingDisplay: formatMoneyDisplay(
          po.totalMinor - po.paidMinor,
          po.currency,
        ),
      }}
      items={detail.items.map(({ item, productName }) => ({
        id: item.id,
        productName,
        itemType: item.itemType,
        description: item.description,
        quantityOrdered: item.quantityOrdered,
        quantityReceived: item.quantityReceived,
        unitCostDisplay: formatMoneyDisplay(item.unitCostMinor, po.currency),
      }))}
      payments={detail.payments.map((p) => ({
        id: p.id,
        paymentMethod: p.paymentMethod,
        paymentReference: p.paymentReference,
        amountDisplay: formatMoneyDisplay(p.amountMinor, p.currency),
        paidAt: p.paidAt.toISOString().slice(0, 10),
      }))}
      canReceive={hasRolePermission(ctx.membership.role, {
        procurement: ["receive"],
      })}
      canPay={hasRolePermission(ctx.membership.role, { procurement: ["pay"] })}
    />
  );
}
