import type { Metadata } from "next";
import { listProductsForTenant } from "@/modules/catalog/service";
import { listInventoryForTenant } from "@/modules/inventory/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { InventoryClient } from "./inventory-client";

export const metadata: Metadata = {
  title: "Physical Inventory",
};

export default async function InventoryPage() {
  const ctx = await requireTenantContext({
    permissions: { inventory: ["read"] },
  });

  const [inv, products] = await Promise.all([
    listInventoryForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
    listProductsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
  ]);

  return (
    <InventoryClient
      items={inv.items.map((i) => ({
        ...i,
        updatedAt: i.updatedAt.toISOString().slice(0, 10),
      }))}
      movements={inv.movements.map((m) => ({
        ...m,
        createdAt: m.createdAt.toISOString().slice(0, 16).replace("T", " "),
      }))}
      lowStockCount={inv.lowStockItems.length}
      products={products.map((p) => ({ id: p.id, name: p.name }))}
      canCreate={hasRolePermission(ctx.membership.role, { inventory: ["create"] })}
      canAdjust={hasRolePermission(ctx.membership.role, { inventory: ["adjust"] })}
    />
  );
}
