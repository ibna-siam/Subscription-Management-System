import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatDurationLabel,
  getProductDetailForTenant,
} from "@/modules/catalog/service";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { ProductDetailActions } from "./product-detail-client";

export const metadata: Metadata = {
  title: "Product Details",
};

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { products: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const { id } = await params;
  let detail;
  try {
    detail = await getProductDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      productId: id,
    });
  } catch {
    notFound();
  }

  const { product, plans } = detail;
  const isPhysical = product.productType === "physical_membership" || product.fulfillmentMode === "physical_access";
  const canCreateSale = hasRolePermission(ctx.membership.role, { sales: ["create"] });
  const canReadInventory = hasRolePermission(ctx.membership.role, { inventory: ["read"] });
  const canReadResources = hasRolePermission(ctx.membership.role, { resources: ["read"] });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/products" className="text-xs font-medium hover:underline" style={{ color: "var(--accent-blue)" }}>
            Back to products
          </Link>
          <h1 className="m-0 mt-1 text-2xl font-semibold">{product.name}</h1>
          <p className="m-0 mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            SKU: <span className="font-mono">{product.sku}</span>, Category:{" "}
            {product.productType.replace(/_/g, " ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {isPhysical && canReadInventory ? (
            <Link href="/inventory" className="btn-secondary text-xs">
              View physical inventory
            </Link>
          ) : null}
          {!isPhysical && canReadResources ? (
            <Link href="/resources/accounts" className="btn-secondary text-xs">
              View digital accounts
            </Link>
          ) : null}
          {canCreateSale && product.isActive ? (
            <Link href={`/sales/new?productId=${product.id}`} className="btn-primary text-xs">
              Create sale
            </Link>
          ) : null}
          <StatusBadge status={product.isActive ? "active" : "archived"} />
        </div>
      </div>

      <ProductDetailActions
        organizationId={ctx.organization.id}
        product={{
          id: product.id,
          name: product.name,
          description: product.description ?? "",
          productType: product.productType,
          fulfillmentMode: product.fulfillmentMode,
          upstreamProviderName: product.upstreamProviderName ?? "",
          isActive: product.isActive,
        }}
        canUpdate={hasRolePermission(ctx.membership.role, { products: ["update"] })}
        canArchive={hasRolePermission(ctx.membership.role, { products: ["archive"] })}
      />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-base font-semibold">
            Subscription plans ({plans.length})
          </h2>
          <Link href="/plans" className="btn-secondary text-xs">
            Create or edit plans
          </Link>
        </div>

        {plans.length === 0 ? (
          <div
            className="rounded-lg p-6 text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No subscription plans attached to this product yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Product plans">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Plan</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Price</th>
                  <th scope="col">Grace days</th>
                  <th scope="col">Renewal mode</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((row) => (
                  <tr key={row.plan.id}>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
