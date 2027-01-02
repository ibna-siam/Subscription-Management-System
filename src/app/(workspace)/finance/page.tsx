import type { Metadata } from "next";
import Link from "next/link";
import { AlertBanner } from "@/components/ui/alert-banner";
import { formatMoneyDisplay } from "@/modules/currency";
import {
  getFinanceOverview,
  getFinancialReconciliationReport,
} from "@/modules/finance/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { FinanceClient } from "./finance-client";

export const metadata: Metadata = {
  title: "Finance & Accounting",
};

export default async function FinancePage() {
  const ctx = await requireTenantContext({
    permissions: { finance: ["read"] },
  });

  let data;
  let reconciliation;
  try {
    [data, reconciliation] = await Promise.all([
      getFinanceOverview({
        organizationId: ctx.organization.id,
        actorRole: ctx.membership.role,
      }),
      getFinancialReconciliationReport({
        organizationId: ctx.organization.id,
        actorRole: ctx.membership.role,
      }),
    ]);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const causeMsg =
      error instanceof Error &&
      "cause" in error &&
      error.cause instanceof Error
        ? error.cause.message
        : "";
    const combined = `${msg} ${causeMsg}`;
    if (
      combined.includes("financial_accounts") ||
      combined.includes("42P01") ||
      combined.includes("does not exist")
    ) {
      return (
        <div className="space-y-6">
          <div>
            <h1 className="m-0 text-2xl font-bold tracking-tight">
              Finance &amp; Accounting Workspace
            </h1>
            <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              Cash &amp; bank accounts, operating expenses, receivables, payables, and
              profitability reporting.
            </p>
          </div>
          <AlertBanner tone="warning" title="Database migration required before using Finance">
            The Finance &amp; Accounting tables (<code>financial_accounts</code>,{" "}
            <code>expense_categories</code>, <code>expenses</code>,{" "}
            <code>account_transactions</code>) have not yet been applied to this
            database. Apply migration{" "}
            <code>drizzle/0005_slow_the_initiative.sql</code> with tenant RLS
            policies to activate this workspace.
          </AlertBanner>
          <div className="flex flex-wrap gap-2">
            <Link href="/analytics" className="btn-secondary text-sm">
              View Analytics &amp; Profit
            </Link>
            <Link href="/reports" className="btn-secondary text-sm">
              View Financial Reports
            </Link>
            <Link href="/dashboard" className="btn-secondary text-sm">
              Return to Dashboard
            </Link>
          </div>
        </div>
      );
    }
    throw error;
  }

  const categoryMap = new Map(data.categories.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight">
            Finance &amp; Accounting
          </h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Currency-separated P&amp;L, cash balances, expenses, receivables, and reconciliation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/sales" className="btn-secondary text-xs">Receivables (Sales)</Link>
          <Link href="/procurement/orders" className="btn-secondary text-xs">Payables (POs)</Link>
          <Link href="/analytics" className="btn-secondary text-xs">Analytics &amp; Profit</Link>
        </div>
      </div>

      {/* Financial Overview & P&L Summary */}
      <section className="space-y-3">
        <h2 className="m-0 text-base font-bold">Financial Overview &amp; P&amp;L Summary</h2>
        {data.byCurrency.length === 0 ? (
          <div className="surface-card p-6 text-sm" style={{ color: "var(--text-secondary)" }}>
            No financial records posted yet.
          </div>
        ) : (
          <div className="space-y-4">
            {data.byCurrency.map((row) => (
              <div key={row.currency} className="surface-card space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: "var(--border-subtle)" }}>
                  <div className="flex items-center gap-2.5">
                    <span
                      className="rounded-md px-2.5 py-1 font-mono text-xs font-bold"
                      style={{
                        backgroundColor: "var(--surface-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {row.currency}
                    </span>
                    <span className="text-sm font-semibold" style={{ color: "var(--text-secondary)" }}>
                      Currency Summary
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-6 text-right">
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                        Net Revenue
                      </div>
                      <div className="font-mono text-base font-bold tabular-nums">
                        {formatMoneyDisplay(row.netRevenueMinor, row.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                        Available Cash
                      </div>
                      <div className="font-mono text-base font-bold tabular-nums" style={{ color: "var(--status-ok-fg)" }}>
                        {formatMoneyDisplay(row.cashBalanceMinor, row.currency)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-3">
                  {/* Profit & Loss */}
                  <div className="surface-card-soft space-y-2.5 p-4">
                    <h3 className="m-0 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                      Profit &amp; Loss
                    </h3>
                    <dl className="m-0 space-y-2 text-xs tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Sales after discounts</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.recognizedRevenueMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Refunds</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.refundsMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Operating expenses</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.operatingExpensesMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: "var(--border-subtle)" }}>
                        <dt className="font-semibold">
                          Net before COGS{" "}
                          <span className="font-normal" style={{ color: "var(--text-muted)" }}>(pending)</span>
                        </dt>
                        <dd className="m-0 font-mono font-bold">{formatMoneyDisplay(row.netBeforeCogsMinor, row.currency)}</dd>
                      </div>
                    </dl>
                  </div>

                  {/* Cash & Account Types */}
                  <div className="surface-card-soft space-y-2.5 p-4">
                    <h3 className="m-0 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                      Cash &amp; Account Breakdown
                    </h3>
                    <dl className="m-0 space-y-2 text-xs tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Cash on hand</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.totalCashOnlyMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Bank accounts</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.totalBankOnlyMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>MFS wallets</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.totalMfsOnlyMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: "var(--border-subtle)" }}>
                        <dt className="font-semibold">Collected cash</dt>
                        <dd className="m-0 font-mono font-bold">{formatMoneyDisplay(row.cashCollectedMinor, row.currency)}</dd>
                      </div>
                    </dl>
                  </div>

                  {/* Balances & Obligations */}
                  <div className="surface-card-soft space-y-2.5 p-4">
                    <h3 className="m-0 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                      Balances &amp; Activity
                    </h3>
                    <dl className="m-0 space-y-2 text-xs tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Accounts receivable</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.accountsReceivableMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Accounts payable</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.accountsPayableMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Digital account acq.</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.digitalAccountAcquisitionMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt style={{ color: "var(--text-secondary)" }}>Historical opening sales</dt>
                        <dd className="m-0 font-mono font-medium">{formatMoneyDisplay(row.historicalOpeningSalesMinor, row.currency)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: "var(--border-subtle)" }}>
                        <dt className="font-semibold">Net internal transfers</dt>
                        <dd className="m-0 font-mono font-bold">{formatMoneyDisplay(row.netInternalTransfersMinor, row.currency)}</dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <FinanceClient
        organizationId={ctx.organization.id}
        baseCurrency={ctx.organization.baseCurrency}
        accounts={data.accounts.map((a) => ({
          id: a.id,
          name: a.name,
          accountType: a.accountType,
          institutionName: a.institutionName,
          currency: a.currency,
          openingBalanceDisplay: formatMoneyDisplay(a.openingBalanceMinor, a.currency),
          moneyInDisplay: formatMoneyDisplay(a.totalInMinor, a.currency),
          moneyOutDisplay: formatMoneyDisplay(a.totalOutMinor, a.currency),
          currentBalanceDisplay: formatMoneyDisplay(a.currentBalanceMinor, a.currency),
          status: a.status,
        }))}
        categories={data.categories.map((c) => ({ id: c.id, name: c.name }))}
        expenses={data.recentExpenses.map((e) => ({
          id: e.id,
          expenseNumber: e.expenseNumber,
          description: e.description,
          categoryName: categoryMap.get(e.categoryId) ?? "Other",
          status: e.status,
          currency: e.currency,
          amountDisplay: formatMoneyDisplay(e.amountMinor, e.currency),
          paidDisplay: formatMoneyDisplay(e.paidMinor, e.currency),
          expenseDate: e.expenseDate.toISOString().slice(0, 10),
        }))}
        canManageAccounts={hasRolePermission(ctx.membership.role, { finance: ["manage_accounts"] })}
        canRecordExpense={hasRolePermission(ctx.membership.role, { finance: ["record_expense"] })}
        canTransfer={hasRolePermission(ctx.membership.role, { finance: ["transfer"] })}
        canVoid={hasRolePermission(ctx.membership.role, { finance: ["void"] })}
      />

      {/* Read-Only Account Reconciliation Check */}
      {reconciliation && reconciliation.items.length > 0 ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-base font-bold">
              Account Balance Reconciliation
            </h2>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: reconciliation.allReconciled
                  ? "var(--status-ok-bg)"
                  : "var(--status-warn-bg)",
                color: reconciliation.allReconciled
                  ? "var(--status-ok-fg)"
                  : "var(--status-warn-fg)",
              }}
            >
              {reconciliation.allReconciled
                ? "All accounts reconciled"
                : `${reconciliation.mismatchCount} mismatch(es) detected`}
            </span>
          </div>
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Account reconciliation">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Opening</th>
                  <th scope="col">Total in</th>
                  <th scope="col">Total out</th>
                  <th scope="col">Expected</th>
                  <th scope="col">Displayed</th>
                  <th scope="col">Difference</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {reconciliation.items.map((r) => (
                  <tr key={r.accountId}>
                    <th scope="row" className="font-semibold">
                      <Link
                        href={`/finance/accounts/${r.accountId}`}
                        className="hover:underline"
                        style={{ color: "var(--accent-blue)" }}
                      >
                        {r.accountName}
                      </Link>
                    </th>
                    <td className="font-mono text-xs tabular-nums">{formatMoneyDisplay(r.openingBalanceMinor, r.currency)}</td>
                    <td className="font-mono text-xs tabular-nums">{formatMoneyDisplay(r.totalInflowsMinor, r.currency)}</td>
                    <td className="font-mono text-xs tabular-nums">{formatMoneyDisplay(r.totalOutflowsMinor, r.currency)}</td>
                    <td className="font-mono text-xs font-semibold tabular-nums">{formatMoneyDisplay(r.expectedBalanceMinor, r.currency)}</td>
                    <td className="font-mono text-xs font-semibold tabular-nums">{formatMoneyDisplay(r.displayedBalanceMinor, r.currency)}</td>
                    <td className="font-mono text-xs font-bold tabular-nums">{formatMoneyDisplay(r.differenceMinor, r.currency)}</td>
                    <td className="text-xs font-semibold">{r.isReconciled ? "OK" : "Mismatch"}</td>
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
