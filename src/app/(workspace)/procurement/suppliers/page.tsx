import type { Metadata } from "next";
import { requireTenantContext } from "@/modules/organizations/context";
import { listSuppliersForTenant } from "@/modules/procurement/service";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { SuppliersClient } from "./suppliers-client";

export const metadata: Metadata = {
  title: "Suppliers",
};

export default async function SuppliersPage() {
  const ctx = await requireTenantContext({
    permissions: { procurement: ["read"] },
  });

  const rows = await listSuppliersForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <SuppliersClient
      suppliers={rows.map((s) => ({
        id: s.id,
        supplierCode: s.supplierCode,
        name: s.name,
        supplierType: s.supplierType,
        status: s.status,
        contactName: s.contactName,
        email: s.email,
        phone: s.phone,
        defaultCurrency: s.defaultCurrency,
      }))}
      canCreate={hasRolePermission(ctx.membership.role, {
        procurement: ["create"],
      })}
      baseCurrency={ctx.organization.baseCurrency}
    />
  );
}
