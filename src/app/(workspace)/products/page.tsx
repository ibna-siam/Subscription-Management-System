import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { listProductsForTenant } from "@/modules/catalog/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { CreateProductForm } from "./products-client";

export const metadata: Metadata = {
  title: "Products",
};

export default async function ProductsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { products: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const canCreate = hasRolePermission(ctx.membership.role, {
    products: ["create"],
  });
  const rows = await listProductsForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
    status: "all",
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Products</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Recurring catalog items with soft-archive protection for historical
            sales integrity.
          </p>
        </div>
        <Link href="/plans" className="btn-secondary text-sm">
          Manage plans
        </Link>
      </div>

      {canCreate ? (
        <CreateProductForm organizationId={ctx.organization.id} />
      ) : null}

      {rows.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No products in your catalog yet. Create your first product above.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Products list">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">SKU</th>
                <th scope="col">Product</th>
                <th scope="col">Category</th>
                <th scope="col">Upstream provider</th>
                <th scope="col">Plans</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="font-mono text-xs">{p.sku}</td>
                  <th scope="row" className="font-normal">
                    <Link
                      href={`/products/${p.id}`}
                      className="font-semibold underline-offset-2 hover:underline"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {p.name}
                    </Link>
                  </th>
                  <td className="text-xs capitalize">
                    {p.productType.replace(/_/g, " ")}
                  </td>
                  <td className="text-xs">{p.upstreamProviderName ?? "—"}</td>
                  <td className="tabular-nums text-xs font-medium">{p.planCount}</td>
                  <td>
                    <StatusBadge status={p.isActive ? "active" : "archived"} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
