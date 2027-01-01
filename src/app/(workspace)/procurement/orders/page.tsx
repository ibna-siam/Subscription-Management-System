import type { Metadata } from "next";
import { listProductsForTenant } from "@/modules/catalog/service";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import {
  listPurchaseOrdersForTenant,
  listSuppliersForTenant,
} from "@/modules/procurement/service";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { OrdersClient } from "./orders-client";

export const metadata: Metadata = {
  title: "Purchase Orders",
};

export default async function PurchaseOrdersPage() {
  const ctx = await requireTenantContext({
    permissions: { procurement: ["read"] },
  });

  const [orders, suppliers, products] = await Promise.all([
    listPurchaseOrdersForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
    listSuppliersForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
    listProductsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
  ]);

  return (
    <OrdersClient
      orders={orders.map((row) => ({
        id: row.po.id,
        poNumber: row.po.poNumber,
        supplierName: row.supplierName,
        status: row.po.status,
        currency: row.po.currency,
        totalDisplay: formatMoneyDisplay(row.po.totalMinor, row.po.currency),
        paidDisplay: formatMoneyDisplay(row.po.paidMinor, row.po.currency),
        outstandingDisplay: formatMoneyDisplay(
          row.po.totalMinor - row.po.paidMinor,
          row.po.currency,
        ),
        itemCount: row.itemCount,
        orderedAt: row.po.orderedAt.toISOString().slice(0, 10),
      }))}
      suppliers={suppliers.map((s) => ({
        id: s.id,
        name: s.name,
        defaultCurrency: s.defaultCurrency,
      }))}
      products={products.map((p) => ({ id: p.id, name: p.name }))}
      canCreate={hasRolePermission(ctx.membership.role, {
        procurement: ["create"],
      })}
      baseCurrency={ctx.organization.baseCurrency}
    />
  );
}
