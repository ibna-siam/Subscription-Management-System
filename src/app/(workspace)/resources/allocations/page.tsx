import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireTenantContext } from "@/modules/organizations/context";
import { listAllocationHistoryForTenant } from "@/modules/resources/service";

export const metadata: Metadata = {
  title: "Allocation History",
};

export default async function AllocationHistoryPage() {
  const ctx = await requireTenantContext({
    permissions: { resources: ["read"] },
  });
  const history = await listAllocationHistoryForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-2xl font-bold tracking-tight">
          Allocation History
        </h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Complete audit trail of digital account seat assignments and releases.
        </p>
      </div>

      {history.length === 0 ? (
        <div className="surface-card p-6 text-sm" style={{ color: "var(--text-secondary)" }}>
          No seat allocations have been recorded yet. Visit{" "}
          <Link href="/resources/accounts" style={{ color: "var(--accent-blue)" }}>
            Digital Accounts
          </Link>{" "}
          to allocate a seat.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Customer</th>
                <th scope="col">Seat</th>
                <th scope="col">Status</th>
                <th scope="col">Start</th>
                <th scope="col">Released / End</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="font-normal">
                    <Link
                      href={`/resources/accounts/${row.digitalAccountId}`}
                      className="font-semibold no-underline hover:underline"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {row.accountLabel}
                    </Link>
                    <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {row.accountIdentifier}
                    </div>
                  </th>
                  <td className="text-sm">{row.customerName}</td>
                  <td className="text-xs">{row.seatLabel ?? "—"}</td>
                  <td>
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {row.startsAt.toISOString().slice(0, 10)}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {row.releasedAt?.toISOString().slice(0, 10) ??
                      row.endsAt?.toISOString().slice(0, 10) ??
                      "—"}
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
