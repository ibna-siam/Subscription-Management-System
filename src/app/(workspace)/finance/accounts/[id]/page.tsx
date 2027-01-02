import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { ACCOUNT_TX_TYPES } from "@/db/schema";
import { NotFoundError } from "@/lib/errors";
import { formatMoneyDisplay } from "@/modules/currency";
import { getFinancialAccountLedger } from "@/modules/finance/service";
import { requireTenantContext } from "@/modules/organizations/context";

export const metadata: Metadata = {
  title: "Account Ledger",
};

export default async function FinancialAccountLedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string; from?: string; to?: string }>;
}) {
  const ctx = await requireTenantContext({
    permissions: { finance: ["read"] },
  });
  const { id } = await params;
  const sp = await searchParams;

  const fromDate = sp.from ? new Date(`${sp.from}T00:00:00.000Z`) : undefined;
  const toDate = sp.to ? new Date(`${sp.to}T23:59:59.999Z`) : undefined;

  let data;
  try {
    data = await getFinancialAccountLedger({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      accountId: id,
      transactionType: sp.type || "all",
      fromDate: fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate : undefined,
      toDate: toDate && !Number.isNaN(toDate.getTime()) ? toDate : undefined,
    });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const { account, transactions, filteredTotalInMinor, filteredTotalOutMinor } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/finance"
            className="text-xs font-medium hover:underline"
            style={{ color: "var(--accent-blue)" }}
          >
            Back to Finance
          </Link>
          <h1 className="m-0 mt-1 text-2xl font-bold tracking-tight">
            {account.name}
          </h1>
          <p className="m-0 mt-0.5 text-sm uppercase" style={{ color: "var(--text-secondary)" }}>
            {account.accountType}
            {account.institutionName ? ` · ${account.institutionName}` : ""}
            {account.accountNumberMasked ? ` · ${account.accountNumberMasked}` : ""}
          </p>
        </div>
        <StatusBadge status={account.status} />
      </div>

      <dl className="m-0 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-4">
          <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Opening balance
          </dt>
          <dd className="m-0 mt-1.5 font-mono text-xl font-bold tabular-nums">
            {formatMoneyDisplay(account.openingBalanceMinor, account.currency)}
          </dd>
        </div>
        <div className="surface-card p-4">
          <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Money in (filtered)
          </dt>
          <dd className="m-0 mt-1.5 font-mono text-xl font-bold tabular-nums" style={{ color: "var(--status-ok-fg)" }}>
            {formatMoneyDisplay(filteredTotalInMinor, account.currency)}
          </dd>
        </div>
        <div className="surface-card p-4">
          <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Money out (filtered)
          </dt>
          <dd className="m-0 mt-1.5 font-mono text-xl font-bold tabular-nums" style={{ color: "var(--status-danger-fg)" }}>
            {formatMoneyDisplay(filteredTotalOutMinor, account.currency)}
          </dd>
        </div>
        <div className="surface-card p-4">
          <dt className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Current balance
          </dt>
          <dd className="m-0 mt-1.5 font-mono text-xl font-bold tabular-nums">
            {formatMoneyDisplay(account.currentBalanceMinor, account.currency)}
          </dd>
        </div>
      </dl>

      <form className="surface-card flex flex-wrap items-end gap-3 p-4" method="get">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Transaction type
          <select
            name="type"
            defaultValue={sp.type || "all"}
            className="field-input min-w-44 text-xs"
            style={{ minBlockSize: "2.375rem" }}
          >
            <option value="all">All types</option>
            {ACCOUNT_TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          From
          <input
            type="date"
            name="from"
            defaultValue={sp.from || ""}
            className="field-input text-xs"
            style={{ minBlockSize: "2.375rem" }}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          To
          <input
            type="date"
            name="to"
            defaultValue={sp.to || ""}
            className="field-input text-xs"
            style={{ minBlockSize: "2.375rem" }}
          />
        </label>
        <button type="submit" className="btn-secondary text-xs">
          Filter
        </button>
        <Link href={`/finance/accounts/${account.id}`} className="btn-secondary text-xs">
          Reset
        </Link>
      </form>

      {transactions.length === 0 ? (
        <div className="surface-card p-6 text-sm" style={{ color: "var(--text-secondary)" }}>
          No transactions match the selected filters.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Account transaction ledger">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Date (UTC)</th>
                <th scope="col">Type</th>
                <th scope="col">Description</th>
                <th scope="col">Reference</th>
                <th scope="col">Money in</th>
                <th scope="col">Money out</th>
                <th scope="col">Running balance</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {t.occurredAt.toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                  <td className="text-xs capitalize">
                    {t.transactionType.replace(/_/g, " ")}
                  </td>
                  <td className="text-xs">{t.description}</td>
                  <td className="font-mono text-xs">
                    {t.referenceId ? t.referenceId.slice(0, 8) : "—"}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums" style={{ color: "var(--status-ok-fg)" }}>
                    {t.direction === "inflow"
                      ? formatMoneyDisplay(t.amountMinor, t.currency)
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums" style={{ color: "var(--status-danger-fg)" }}>
                    {t.direction === "outflow"
                      ? formatMoneyDisplay(t.amountMinor, t.currency)
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs font-bold tabular-nums">
                    {formatMoneyDisplay(t.balanceAfterMinor, t.currency)}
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
