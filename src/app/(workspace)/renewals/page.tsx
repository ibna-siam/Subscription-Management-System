import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listRenewalQueueForTenant } from "@/modules/subscriptions/service";

export const metadata: Metadata = {
  title: "Renewal Queue",
};

export default async function RenewalsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { renewals: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const rows = await listRenewalQueueForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Renewal queue</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Ordered by upcoming term end. Internal renewal workflow is strictly
            separated from upstream vendor account provisioning.
          </p>
        </div>
        <Link href="/renewals/calendar" className="btn-secondary text-sm">
          Calendar view
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg p-8 text-center text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
          No active, past-due, or expired subscriptions in the renewal queue.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Renewal queue">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Product / Plan</th>
                <th scope="col">Status</th>
                <th scope="col">Due date</th>
                <th scope="col">Expected amount</th>
                <th scope="col">Renewal event</th>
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
                  <td className="font-mono text-xs tabular-nums">
                    {r.subscription.currentPeriodEnd?.toISOString().slice(0, 10) ?? "—"}
                  </td>
                  <td className="font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(
                      r.subscription.priceMinor,
                      r.subscription.currency,
                    )}
                  </td>
                  <td>
                    {r.latestRenewalEvent ? (
                      <StatusBadge status={r.latestRenewalEvent.status} />
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        Not opened
                      </span>
                    )}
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
