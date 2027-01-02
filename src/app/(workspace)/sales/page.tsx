import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listSalesForTenant } from "@/modules/sales/service";

export const metadata: Metadata = {
  title: "Sales",
};

const SALE_FILTER_TABS = [
  { key: "all", label: "All" },
  { key: "due", label: "Due / Unpaid" },
  { key: "paid", label: "Paid" },
  { key: "partially_refunded", label: "Partially refunded" },
  { key: "refunded", label: "Refunded" },
] as const;

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { sales: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const sp = await searchParams;
  const statusFilter = sp.status || "all";

  const canCreate = hasRolePermission(ctx.membership.role, {
    sales: ["create"],
  });
  const result = await listSalesForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
    status: statusFilter,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Sales</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Immutable transaction ledger with multi-currency FX snapshots.
          </p>
        </div>
        {canCreate ? (
          <Link href="/sales/new" className="btn-primary text-sm">
            New sale
          </Link>
        ) : null}
      </div>

      <nav aria-label="Filter sales by status">
        <ul className="m-0 flex flex-wrap gap-2 list-none p-0" role="list">
          {SALE_FILTER_TABS.map((tab) => {
            const selected = statusFilter === tab.key;
            const href = tab.key === "all" ? "/sales" : `/sales?status=${tab.key}`;
            return (
              <li key={tab.key}>
                <Link
                  href={href}
                  aria-current={selected ? "page" : undefined}
                  className="inline-flex min-h-9 items-center rounded-md px-3 py-1.5 text-xs font-semibold no-underline"
                  style={{
                    backgroundColor: selected ? "var(--accent)" : "var(--bg-surface)",
                    color: selected ? "var(--accent-fg)" : "var(--text-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {tab.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {result.items.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No sales recorded yet. Create your first sale to start tracking
          subscriptions and payments.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Sales ledger">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Sale #</th>
                <th scope="col">Customer</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Total</th>
                <th scope="col">Paid</th>
                <th scope="col">FX Rate Snapshot</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((row) => (
                <tr key={row.sale.id}>
                  <th scope="row">
                    <Link
                      href={`/sales/${row.sale.id}`}
                      className="font-mono text-xs font-semibold underline-offset-2 hover:underline"
                      style={{ color: "var(--accent-blue)" }}
                    >
                      {row.sale.saleNumber}
                    </Link>
                  </th>
                  <td className="text-sm">{row.customerName}</td>
                  <td className="text-xs capitalize">{row.sale.saleType}</td>
                  <td><StatusBadge status={row.sale.status} /></td>
                  <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(row.sale.totalMinor, row.sale.currency)}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {formatMoneyDisplay(row.sale.paidMinor, row.sale.currency)}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {row.sale.exchangeRateToBase} ({row.sale.baseCurrencySnapshot})
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {row.sale.createdAt.toISOString().slice(0, 10)}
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
