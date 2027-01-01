import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listPaymentsForTenant } from "@/modules/sales/service";

export const metadata: Metadata = {
  title: "Payments",
};

export default async function PaymentsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { payments: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const rows = await listPaymentsForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Payments</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Append-only payment collection ledger across cash, bank transfer, MFS,
            card, and manual methods.
          </p>
        </div>
        <Link href="/refunds" className="btn-secondary text-sm">
          Open refunds
        </Link>
      </div>

      {rows.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No payments recorded yet.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Payments ledger">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Paid at (UTC)</th>
                <th scope="col">Sale #</th>
                <th scope="col">Customer</th>
                <th scope="col">Method</th>
                <th scope="col">Reference</th>
                <th scope="col">Amount</th>
                <th scope="col">Base Snapshot</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.payment.id}>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {r.payment.paidAt.toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                  <td>
                    <Link href={`/sales/${r.payment.saleId}`} className="font-mono text-xs font-semibold hover:underline" style={{ color: "var(--accent-blue)" }}>
                      {r.saleNumber}
                    </Link>
                  </td>
                  <td className="text-sm">{r.customerName}</td>
                  <td className="text-xs capitalize">{r.payment.paymentMethod.replace(/_/g, " ")}</td>
                  <td className="font-mono text-xs">{r.payment.paymentReference ?? "—"}</td>
                  <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(r.payment.amountMinor, r.payment.currency)}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {formatMoneyDisplay(
                      r.payment.amountBaseMinor,
                      r.payment.baseCurrencySnapshot,
                    )}
                  </td>
                  <td><StatusBadge status={r.payment.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
