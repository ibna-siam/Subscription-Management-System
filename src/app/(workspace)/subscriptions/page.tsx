import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listSubscriptionsForTenant } from "@/modules/subscriptions/service";

export const metadata: Metadata = {
  title: "Subscriptions",
};

const TABS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "expiring_soon", label: "Expiring soon (7d)" },
  { key: "past_due", label: "Past due" },
  { key: "pending_payment", label: "Pending payment" },
  { key: "paused", label: "Paused" },
  { key: "expired", label: "Expired" },
  { key: "canceled", label: "Canceled" },
] as const;

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { subscriptions: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const params = await searchParams;
  const statusFilter = params.status || "all";
  const canCreate = hasRolePermission(ctx.membership.role, {
    subscriptions: ["create"],
  });

  const rows = await listSubscriptionsForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
    statusFilter,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Subscriptions</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Seven-state recurring subscription lifecycle. &ldquo;Expiring soon&rdquo;
            is computed dynamically from active periods.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate ? (
            <Link href="/subscriptions/new-existing" className="btn-primary text-sm">
              Add Existing Subscription
            </Link>
          ) : null}
          <Link href="/renewals" className="btn-secondary text-sm">
            Open renewal queue
          </Link>
        </div>
      </div>

      <nav aria-label="Filter subscriptions by lifecycle state">
        <ul className="m-0 flex flex-wrap gap-2 list-none p-0" role="list">
          {TABS.map((tab) => {
            const selected = statusFilter === tab.key;
            const href =
              tab.key === "all"
                ? "/subscriptions"
                : `/subscriptions?status=${tab.key}`;
            return (
              <li key={tab.key}>
                <Link
                  href={href}
                  aria-current={selected ? "page" : undefined}
                  className="inline-flex min-h-9 items-center rounded-md px-3 py-1.5 text-xs font-semibold no-underline"
                  style={{
                    backgroundColor: selected
                      ? "var(--accent)"
                      : "var(--bg-surface)",
                    color: selected
                      ? "var(--accent-fg)"
                      : "var(--text-secondary)",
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

      {rows.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No subscriptions match the selected lifecycle view.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Subscriptions list">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Product & plan</th>
                <th scope="col">Status</th>
                <th scope="col">Renewal mode</th>
                <th scope="col">Current period</th>
                <th scope="col">Price</th>
                <th scope="col">Upstream</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.subscription.id}>
                  <th scope="row" className="font-normal">
                    <Link
                      href={`/subscriptions/${r.subscription.id}`}
                      className="font-semibold underline-offset-2 hover:underline"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {r.customerName}
                    </Link>
                  </th>
                  <td className="text-xs">
                    {r.productName} ({r.planName})
                  </td>
                  <td><StatusBadge status={r.subscription.status} /></td>
                  <td className="text-xs">
                    {r.subscription.renewalMode.replace(/_/g, " ")}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {r.subscription.currentPeriodStart?.toISOString().slice(0, 10) ?? "—"}{" "}
                    to{" "}
                    {r.subscription.currentPeriodEnd?.toISOString().slice(0, 10) ?? "—"}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(
                      r.subscription.priceMinor,
                      r.subscription.currency,
                    )}
                  </td>
                  <td className="text-xs">
                    {r.subscription.upstreamActionRequired
                      ? "Manual action"
                      : "None"}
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
