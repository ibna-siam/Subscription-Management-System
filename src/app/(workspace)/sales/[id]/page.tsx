import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { getDb } from "@/db/client";
import {
  formatMinorUnitsToMajorString,
  formatMoneyDisplay,
} from "@/modules/currency";
import { listActiveFinancialAccountsSafe } from "@/modules/finance/ledger";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { getSaleDetailForTenant } from "@/modules/sales/service";
import { SalePaymentForm } from "./sale-payment-form";

export const metadata: Metadata = {
  title: "Sale Details",
};

export default async function SaleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { sales: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const { id } = await params;
  let detail;
  try {
    detail = await getSaleDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      saleId: id,
    });
  } catch {
    notFound();
  }

  const { sale, customer, items, payments, refunds, linkedSubscriptionId } = detail;
  const financialAccounts = await listActiveFinancialAccountsSafe(
    ctx.organization.id,
    getDb(),
  );
  const matchingAccounts = financialAccounts
    .filter((a) => a.currency === sale.currency)
    .map((a) => ({
      id: a.id,
      label: `${a.name} (${a.accountType.toUpperCase()} — ${formatMoneyDisplay(a.currentBalanceMinor, a.currency)})`,
    }));
  const remaining = sale.totalMinor - sale.paidMinor;
  const canRecordPayment =
    hasRolePermission(ctx.membership.role, { payments: ["record"] }) &&
    remaining > 0n &&
    sale.status !== "voided" &&
    sale.status !== "draft" &&
    sale.status !== "refunded";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/sales" className="text-xs font-medium hover:underline" style={{ color: "var(--accent-blue)" }}>
            Back to sales
          </Link>
          <h1 className="m-0 mt-1 font-mono text-2xl font-semibold">
            {sale.saleNumber}
          </h1>
          <p className="m-0 mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            Customer:{" "}
            <Link href={`/customers/${customer.id}`} className="underline-offset-2 hover:underline">
              {customer.displayName}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {linkedSubscriptionId ? (
            <Link
              href={`/subscriptions/${linkedSubscriptionId}`}
              className="btn-secondary text-xs"
            >
              View linked subscription
            </Link>
          ) : null}
          <StatusBadge status={sale.status} />
        </div>
      </div>

      <section
        className="grid gap-4 rounded-lg p-5 sm:grid-cols-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Total ({sale.currency})
          </p>
          <p className="m-0 mt-1 font-mono text-lg font-semibold tabular-nums">
            {formatMoneyDisplay(sale.totalMinor, sale.currency)}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Base equivalent snapshot
          </p>
          <p className="m-0 mt-1 font-mono text-sm font-medium tabular-nums">
            {formatMoneyDisplay(sale.totalBaseMinor, sale.baseCurrencySnapshot)}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Paid
          </p>
          <p className="m-0 mt-1 font-mono text-lg font-semibold tabular-nums">
            {formatMoneyDisplay(sale.paidMinor, sale.currency)}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Remaining balance
          </p>
          <p className="m-0 mt-1 font-mono text-lg font-semibold tabular-nums">
            {formatMoneyDisplay(remaining > 0n ? remaining : 0n, sale.currency)}
          </p>
        </div>
      </section>

      {canRecordPayment ? (
        <SalePaymentForm
          organizationId={ctx.organization.id}
          saleId={sale.id}
          saleCurrency={sale.currency}
          remainingMajor={formatMinorUnitsToMajorString(remaining, sale.currency)}
          financialAccounts={matchingAccounts}
        />
      ) : null}

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">Line items (immutable snapshots)</h2>
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Sale line items">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Plan</th>
                <th scope="col">Qty</th>
                <th scope="col">Unit price</th>
                <th scope="col">Discount</th>
                <th scope="col">Line total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="font-medium">{item.productNameSnapshot}</td>
                  <td className="text-xs">{item.planNameSnapshot}</td>
                  <td className="tabular-nums text-xs">{item.quantity}</td>
                  <td className="font-mono text-xs tabular-nums">
                    {formatMoneyDisplay(item.unitPriceMinor, item.currency)}
                  </td>
                  <td className="font-mono text-xs tabular-nums">
                    {formatMoneyDisplay(item.discountMinor, item.currency)}
                  </td>
                  <td className="font-mono text-xs font-semibold tabular-nums">
                    {formatMoneyDisplay(item.lineTotalMinor, item.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Payments ({payments.length}) & Refunds ({refunds.length})
        </h2>
        {payments.length === 0 ? (
          <div className="rounded-lg p-5 text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
            No payments recorded for this sale yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Sale payments">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Paid at</th>
                  <th scope="col">Method</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Refunded</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono text-xs tabular-nums">{p.paidAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td className="text-xs capitalize">{p.paymentMethod.replace(/_/g, " ")}</td>
                    <td className="font-mono text-xs">{p.paymentReference ?? "—"}</td>
                    <td className="font-mono text-xs font-semibold tabular-nums">{formatMoneyDisplay(p.amountMinor, p.currency)}</td>
                    <td className="font-mono text-xs tabular-nums">{formatMoneyDisplay(p.refundedMinor, p.currency)}</td>
                    <td><StatusBadge status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {refunds.length > 0 ? (
        <section className="space-y-3">
          <h2 className="m-0 text-base font-semibold">
            Refunds ({refunds.length})
          </h2>
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Sale refunds">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Refunded at</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {refunds.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs tabular-nums">{r.refundedAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td className="font-mono text-xs">{r.refundReference ?? "—"}</td>
                    <td className="font-mono text-xs font-semibold tabular-nums">{formatMoneyDisplay(r.amountMinor, r.currency)}</td>
                    <td className="text-xs">{r.reason}</td>
                    <td><StatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
