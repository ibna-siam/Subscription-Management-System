import type { Metadata } from "next";
import { AlertBanner } from "@/components/ui/alert-banner";
import { getBusinessAnalyticsForTenant } from "@/modules/analytics/service";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";

export const metadata: Metadata = {
  title: "Analytics & Profitability",
};

export default async function AnalyticsPage() {
  const ctx = await requireTenantContext({
    permissions: { reports: ["read"] },
  });

  const data = await getBusinessAnalyticsForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-bold tracking-tight">
          Analytics &amp; Operational Profitability
        </h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Currency-separated sales, cash collection, procurement cost, and
          subscription metrics computed with exact integer arithmetic.
        </p>
      </div>

      <AlertBanner tone="info" title="Costing & currency disclosure">
        Operational cash margin equals net cash collected minus non-canceled
        purchase order costs in the same currency. Currencies are never summed
        together without explicit conversion, and metrics are labeled as
        operational cash figures rather than accrual GAAP accounting revenue.
      </AlertBanner>

      {/* Currency-Wise Financial & Profitability Table */}
      <section className="space-y-3">
        <h2 className="m-0 text-base font-bold">
          Revenue, cost &amp; margin by currency
        </h2>
        {data.byCurrency.length === 0 ? (
          <div className="surface-card p-6 text-sm" style={{ color: "var(--text-secondary)" }}>
            No sales, payments, or purchase orders recorded yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Currency</th>
                  <th scope="col">Gross sales</th>
                  <th scope="col">Discounts</th>
                  <th scope="col">After discounts</th>
                  <th scope="col">Collected cash</th>
                  <th scope="col">Refunds</th>
                  <th scope="col">Net collected</th>
                  <th scope="col">Receivables</th>
                  <th scope="col">Procurement (PO)</th>
                  <th scope="col">Payables</th>
                  <th scope="col">Op. cash margin</th>
                </tr>
              </thead>
              <tbody>
                {data.byCurrency.map((row) => (
                  <tr key={row.currency}>
                    <th scope="row" className="font-mono font-bold">
                      {row.currency}
                    </th>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.grossSalesBeforeDiscountsMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.discountsMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                      {formatMoneyDisplay(row.grossSalesMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.cashCollectedMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.refundsMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                      {formatMoneyDisplay(row.netCollectedMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(
                        row.outstandingReceivableMinor,
                        row.currency,
                      )}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.procurementCostMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.supplierPayableMinor, row.currency)}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs font-bold tabular-nums">
                      {row.hasCostData ? (
                        <>
                          {formatMoneyDisplay(
                            row.operationalCashMarginMinor,
                            row.currency,
                          )}
                          {row.marginBasisPoints !== null ? (
                            <span
                              className="ml-1.5 font-normal"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {" "}
                              ({(row.marginBasisPoints / 100).toFixed(2)}%)
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>
                          Cost data incomplete
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Subscription, Digital Account & Inventory KPI Grid */}
      <div className="grid gap-4 md:grid-cols-3">
        <section className="surface-card p-5 space-y-2">
          <h2 className="m-0 text-sm font-bold">Subscription performance</h2>
          <dl className="m-0 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <dt style={{ color: "var(--text-muted)" }}>Total</dt>
            <dd className="m-0 text-right font-semibold">{data.subscriptionMetrics.total}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Active</dt>
            <dd className="m-0 text-right font-semibold">{data.subscriptionMetrics.active}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Past due</dt>
            <dd className="m-0 text-right font-semibold">{data.subscriptionMetrics.past_due}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Expired / Canceled</dt>
            <dd className="m-0 text-right font-semibold">
              {data.subscriptionMetrics.expired + data.subscriptionMetrics.canceled}
            </dd>
            <dt style={{ color: "var(--text-muted)" }}>Renewal completion</dt>
            <dd className="m-0 text-right font-semibold">
              {data.subscriptionMetrics.renewalSuccessRatePct !== null
                ? `${data.subscriptionMetrics.renewalSuccessRatePct}%`
                : "No decided events"}
            </dd>
          </dl>
        </section>

        <section className="surface-card p-5 space-y-2">
          <h2 className="m-0 text-sm font-bold">Digital account capacity</h2>
          <dl className="m-0 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <dt style={{ color: "var(--text-muted)" }}>Accounts</dt>
            <dd className="m-0 text-right font-semibold">{data.digitalAccountStats.totalAccounts}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Total seats</dt>
            <dd className="m-0 text-right font-semibold">{data.digitalAccountStats.totalSeats}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Occupied seats</dt>
            <dd className="m-0 text-right font-semibold">{data.digitalAccountStats.occupiedSeats}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Available seats</dt>
            <dd className="m-0 text-right font-semibold">{data.digitalAccountStats.availableSeats}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Fully allocated</dt>
            <dd className="m-0 text-right font-semibold">{data.digitalAccountStats.fullyAllocatedCount}</dd>
          </dl>
        </section>

        <section className="surface-card p-5 space-y-2">
          <h2 className="m-0 text-sm font-bold">Physical inventory</h2>
          <dl className="m-0 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <dt style={{ color: "var(--text-muted)" }}>Tracked items</dt>
            <dd className="m-0 text-right font-semibold">{data.inventoryStats.totalItems}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Units on hand</dt>
            <dd className="m-0 text-right font-semibold">{data.inventoryStats.totalUnitsOnHand}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Low stock</dt>
            <dd className="m-0 text-right font-semibold">{data.inventoryStats.lowStockCount}</dd>
            <dt style={{ color: "var(--text-muted)" }}>Out of stock</dt>
            <dd className="m-0 text-right font-semibold">{data.inventoryStats.outOfStockCount}</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
