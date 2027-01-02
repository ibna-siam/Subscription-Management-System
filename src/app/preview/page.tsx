import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { isDevPreviewEnabled } from "@/lib/env";
import {
  PREVIEW_CURRENCY_SUMMARY,
  PREVIEW_KPIS,
  PREVIEW_NOTIFICATIONS,
  PREVIEW_ORG,
  PREVIEW_RENEWAL_QUEUE,
} from "@/modules/preview/sample-data";

export const metadata: Metadata = {
  title: "Design Preview (Development Only)",
};

export const dynamic = "force-dynamic";

export default function DevDesignPreviewPage() {
  // Hard safety gate: NEVER accessible in production or when DEV_PREVIEW_MODE is disabled
  if (!isDevPreviewEnabled()) {
    notFound();
  }

  return (
    <div className="min-h-dvh px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <AlertBanner tone="warning" title="Development Design Preview Mode (Synthetic Data)">
          This route renders isolated sample data solely for visual inspection
          when Neon PostgreSQL is not yet configured. It performs zero database
          reads or writes and returns HTTP 404 in production.
        </AlertBanner>

        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="m-0 text-xs font-semibold" style={{ color: "var(--accent)" }}>
              Subscription Ledger
            </p>
            <h1 className="m-0 mt-0.5 text-2xl font-semibold">
              {PREVIEW_ORG.name}
            </h1>
            <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              Base currency: {PREVIEW_ORG.baseCurrency}, Timezone:{" "}
              {PREVIEW_ORG.timezone}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href="/login" className="btn-secondary text-sm">
              Auth screen
            </Link>
            <span className="btn-primary text-sm opacity-90">New sale</span>
          </div>
        </header>

        <dl className="m-0 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PREVIEW_KPIS.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg p-4"
              style={{
                backgroundColor: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
                boxShadow: "var(--surface-shadow)",
              }}
            >
              <dt className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                {kpi.label}
              </dt>
              <dd
                className="m-0 mt-1.5 text-2xl font-semibold tabular-nums"
                style={{
                  color:
                    kpi.tone === "warn"
                      ? "var(--status-warn-fg)"
                      : kpi.tone === "blue"
                        ? "var(--accent-blue)"
                        : kpi.tone === "teal"
                          ? "var(--accent)"
                          : "var(--text-primary)",
                }}
              >
                {kpi.value}
              </dd>
              <dd className="m-0 mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                {kpi.note}
              </dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-8">
            <h2 className="m-0 text-base font-semibold">
              Upcoming renewal queue
            </h2>
            <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Preview renewal queue">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Product / Plan</th>
                    <th scope="col">Status</th>
                    <th scope="col">Due</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Channel</th>
                  </tr>
                </thead>
                <tbody>
                  {PREVIEW_RENEWAL_QUEUE.map((row) => (
                    <tr key={row.id}>
                      <th scope="row" className="font-normal">
                        <span className="block font-semibold">{row.customer}</span>
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {row.company}
                        </span>
                      </th>
                      <td className="text-xs">
                        {row.product} ({row.plan})
                      </td>
                      <td><StatusBadge status={row.status} /></td>
                      <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                        {row.dueDate}
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                        {row.amount}
                      </td>
                      <td className="text-xs">{row.channel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3 lg:col-span-4">
            <h2 className="m-0 text-base font-semibold">
              Recent notification outbox
            </h2>
            <ul
              className="m-0 list-none divide-y rounded-lg p-0"
              role="list"
              style={{
                backgroundColor: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
                boxShadow: "var(--surface-shadow)",
              }}
            >
              {PREVIEW_NOTIFICATIONS.map((n) => (
                <li
                  key={n.id}
                  className="flex items-center justify-between gap-2 px-4 py-3 text-xs"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div className="min-w-0">
                    <p className="m-0 font-mono font-semibold">{n.event}</p>
                    <p className="m-0 truncate" style={{ color: "var(--text-muted)" }}>
                      {n.channel}: {n.recipient}
                    </p>
                  </div>
                  <StatusBadge status={n.status} />
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="space-y-3">
          <h2 className="m-0 text-base font-semibold">
            Currency-wise financial summary (separated currencies)
          </h2>
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Preview currency summary">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Currency</th>
                  <th scope="col">Gross</th>
                  <th scope="col">Collected</th>
                  <th scope="col">Refunded</th>
                  <th scope="col">Net collected</th>
                  <th scope="col">Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {PREVIEW_CURRENCY_SUMMARY.map((c) => (
                  <tr key={c.currency}>
                    <th scope="row" className="font-mono text-xs font-semibold">
                      {c.currency}
                    </th>
                    <td className="font-mono text-xs tabular-nums">{c.gross}</td>
                    <td className="font-mono text-xs tabular-nums">{c.collected}</td>
                    <td className="font-mono text-xs tabular-nums">{c.refunded}</td>
                    <td className="font-mono text-xs font-semibold tabular-nums">{c.net}</td>
                    <td className="font-mono text-xs tabular-nums">{c.outstanding}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
