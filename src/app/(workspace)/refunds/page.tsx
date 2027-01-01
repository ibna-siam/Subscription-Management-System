import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatMinorUnitsToMajorString,
  formatMoneyDisplay,
} from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import {
  listPaymentsForTenant,
  listRefundsForTenant,
} from "@/modules/sales/service";
import { RecordRefundForm } from "./refund-form";

export const metadata: Metadata = {
  title: "Refunds",
};

export default async function RefundsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { payments: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const canRefund = hasRolePermission(ctx.membership.role, {
    payments: ["refund"],
  });

  const [refundRows, paymentRows] = await Promise.all([
    listRefundsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    }),
    canRefund
      ? listPaymentsForTenant({
          organizationId: ctx.organization.id,
          actorRole: ctx.membership.role,
        })
      : Promise.resolve([]),
  ]);

  const refundable = paymentRows
    .filter((r) => r.payment.amountMinor > r.payment.refundedMinor)
    .map((r) => {
      const rem = r.payment.amountMinor - r.payment.refundedMinor;
      return {
        id: r.payment.id,
        currency: r.payment.currency,
        maxMajor: formatMinorUnitsToMajorString(rem, r.payment.currency),
        label: `${r.saleNumber} — ${r.customerName} (max ${formatMoneyDisplay(rem, r.payment.currency)})`,
      };
    });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Refunds</h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Immutable full and partial refund records linked to original payments.
        </p>
      </div>

      {canRefund ? (
        <RecordRefundForm
          organizationId={ctx.organization.id}
          refundablePayments={refundable}
        />
      ) : null}

      {refundRows.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No refunds recorded.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Refunds ledger">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Refunded at</th>
                <th scope="col">Sale #</th>
                <th scope="col">Customer</th>
                <th scope="col">Amount</th>
                <th scope="col">Reason</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {refundRows.map((r) => (
                <tr key={r.refund.id}>
                  <td className="font-mono text-xs tabular-nums">
                    {r.refund.refundedAt.toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                  <td className="font-mono text-xs font-semibold">{r.saleNumber}</td>
                  <td className="text-sm">{r.customerName}</td>
                  <td className="font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(r.refund.amountMinor, r.refund.currency)}
                  </td>
                  <td className="text-xs">{r.refund.reason}</td>
                  <td><StatusBadge status={r.refund.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
