import type { Metadata } from "next";
import Link from "next/link";
import { listSupportedCurrencies } from "@/modules/currency";
import { listExchangeRatesForTenant } from "@/modules/exchange-rates/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { AddExchangeRateForm } from "./exchange-rate-form";

export const metadata: Metadata = {
  title: "Exchange Rate Ledger",
};

function buildPageHref(
  params: { currency?: string; dateFrom?: string; dateTo?: string },
  page: number,
): string {
  const sp = new URLSearchParams();
  if (params.currency) sp.set("currency", params.currency);
  if (params.dateFrom) sp.set("dateFrom", params.dateFrom);
  if (params.dateTo) sp.set("dateTo", params.dateTo);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/exchange-rates?${qs}` : "/exchange-rates";
}

export default async function ExchangeRatesPage({
  searchParams,
}: {
  searchParams: Promise<{
    currency?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: string;
  }>;
}) {
  const ctx = await requireTenantContext({
    permissions: { organization: ["read"] },
  });
  const params = await searchParams;
  const canManageRates = hasRolePermission(ctx.membership.role, {
    settings: ["manage_currency"],
  });

  const currencies = listSupportedCurrencies({ includeExtended: true });
  const ledger = await listExchangeRatesForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
    rawFilters: {
      currency: params.currency,
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      page: params.page ?? "1",
      pageSize: 25,
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Exchange rate ledger</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Append-only FX conversion history for{" "}
          <strong>{ctx.organization.name}</strong> (accounting base currency:{" "}
          <span className="font-mono font-semibold">
            {ctx.organization.baseCurrency}
          </span>
          ). Historical rows are preserved permanently.
        </p>
      </div>

      {canManageRates ? (
        <AddExchangeRateForm
          organizationId={ctx.organization.id}
          defaultBaseCurrency={ctx.organization.baseCurrency}
          currencies={currencies}
        />
      ) : null}

      {/* Filter Bar */}
      <search>
        <form
          action="/exchange-rates"
          method="GET"
          aria-label="Filter historical exchange rates"
          className="grid gap-4 rounded-lg p-4 sm:grid-cols-12 sm:items-end"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex flex-col gap-1 sm:col-span-4">
            <label htmlFor="fx-filter-currency" className="text-xs font-medium">
              Filter by currency
            </label>
            <select
              id="fx-filter-currency"
              name="currency"
              defaultValue={params.currency ?? ""}
              className="field-input"
            >
              <option value="">All currencies</option>
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1 sm:col-span-3">
            <label htmlFor="fx-filter-from" className="text-xs font-medium">
              Effective from date
            </label>
            <input
              id="fx-filter-from"
              name="dateFrom"
              type="date"
              defaultValue={params.dateFrom ?? ""}
              className="field-input tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1 sm:col-span-3">
            <label htmlFor="fx-filter-to" className="text-xs font-medium">
              Effective to date
            </label>
            <input
              id="fx-filter-to"
              name="dateTo"
              type="date"
              defaultValue={params.dateTo ?? ""}
              className="field-input tabular-nums"
            />
          </div>

          <div className="flex items-center gap-2 sm:col-span-2">
            <button type="submit" className="btn-secondary flex-1">
              Apply filters
            </button>
            {params.currency || params.dateFrom || params.dateTo ? (
              <Link
                href="/exchange-rates"
                className="text-xs font-semibold underline-offset-2 hover:underline"
                style={{ color: "var(--accent)" }}
              >
                Reset
              </Link>
            ) : null}
          </div>
        </form>
      </search>

      {/* Historical Ledger Table */}
      <section aria-labelledby="fx-history-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="fx-history-heading" className="m-0 text-base font-semibold">
            Historical exchange rates ({ledger.total})
          </h2>
          <p
            className="m-0 text-xs tabular-nums"
            style={{ color: "var(--text-muted)" }}
          >
            Page {ledger.page} of {ledger.totalPages}
          </p>
        </div>

        {ledger.items.length === 0 ? (
          <div
            className="rounded-lg p-8 text-center text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No exchange rate records found for the current filter selection.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="fx-ledger-caption"
            className="table-scroll-region"
          >
            <table className="data-table">
              <caption id="fx-ledger-caption" className="visually-hidden">
                Append-only organization exchange rate history
              </caption>
              <thead>
                <tr>
                  <th scope="col">Conversion direction</th>
                  <th scope="col">Rate (numeric 18,8)</th>
                  <th scope="col">Effective at (UTC)</th>
                  <th scope="col">Source</th>
                  <th scope="col">Recorded by</th>
                  <th scope="col">Recorded at (UTC)</th>
                  <th scope="col">Notes</th>
                </tr>
              </thead>
              <tbody>
                {ledger.items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row" className="whitespace-nowrap font-mono text-xs font-semibold">
                      1 {item.baseCurrency} &rarr; {item.quoteCurrency}
                    </th>
                    <td className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums">
                      {item.rate} {item.quoteCurrency}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {item.effectiveAt.toISOString().slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="text-xs">{item.rateSource}</td>
                    <td className="text-xs">
                      {item.createdByName ?? item.createdByEmail ?? "Operator"}
                    </td>
                    <td
                      className="whitespace-nowrap font-mono text-xs tabular-nums"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {item.createdAt.toISOString().slice(0, 19).replace("T", " ")}
                    </td>
                    <td
                      className="max-w-xs truncate text-xs"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {item.notes ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {ledger.totalPages > 1 ? (
          <nav
            aria-label="Exchange rate pagination"
            className="flex items-center justify-between pt-2"
          >
            {ledger.page > 1 ? (
              <Link
                href={buildPageHref(params, ledger.page - 1)}
                className="btn-secondary text-xs"
              >
                Previous page
              </Link>
            ) : (
              <span />
            )}
            {ledger.page < ledger.totalPages ? (
              <Link
                href={buildPageHref(params, ledger.page + 1)}
                className="btn-secondary text-xs"
              >
                Next page
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
