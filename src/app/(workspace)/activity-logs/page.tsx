import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ACTIVITY_ACTIONS,
  listActivityLogsForTenant,
} from "@/modules/activity-logs/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listOrganizationStaffDirectory } from "@/modules/rbac/staff-service";

export const metadata: Metadata = {
  title: "Activity Logs",
};

function buildAuditPageHref(
  params: {
    search?: string;
    action?: string;
    actorUserId?: string;
    dateFrom?: string;
    dateTo?: string;
  },
  page: number,
): string {
  const sp = new URLSearchParams();
  if (params.search) sp.set("search", params.search);
  if (params.action) sp.set("action", params.action);
  if (params.actorUserId) sp.set("actorUserId", params.actorUserId);
  if (params.dateFrom) sp.set("dateFrom", params.dateFrom);
  if (params.dateTo) sp.set("dateTo", params.dateTo);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/activity-logs?${qs}` : "/activity-logs";
}

export default async function ActivityLogsPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    action?: string;
    actorUserId?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: string;
  }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { activity_logs: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const params = await searchParams;

  const [auditPage, directory] = await Promise.all([
    listActivityLogsForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      rawFilters: {
        search: params.search,
        action: params.action,
        actorUserId: params.actorUserId,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        page: params.page ?? "1",
        pageSize: 20,
      },
    }),
    listOrganizationStaffDirectory(ctx),
  ]);

  const hasActiveFilters = Boolean(
    params.search ||
      params.action ||
      params.actorUserId ||
      params.dateFrom ||
      params.dateTo,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Activity log viewer</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Immutable, secret-redacted governance and security audit trail for{" "}
          <strong>{ctx.organization.name}</strong>. Entries cannot be modified
          or deleted.
        </p>
      </div>

      <search>
        <form
          action="/activity-logs"
          method="GET"
          aria-label="Search and filter activity logs"
          className="space-y-4 rounded-lg p-4 sm:p-5"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="grid gap-4 sm:grid-cols-12">
            <div className="flex flex-col gap-1 sm:col-span-5">
              <label htmlFor="audit-search" className="text-xs font-medium">
                Search action, entity, actor, or correlation ID
              </label>
              <input
                id="audit-search"
                name="search"
                type="search"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                defaultValue={params.search ?? ""}
                placeholder="e.g. exchange_rate or req_"
                className="field-input"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-4">
              <label htmlFor="audit-action" className="text-xs font-medium">
                Action filter
              </label>
              <select
                id="audit-action"
                name="action"
                defaultValue={params.action ?? ""}
                className="field-input"
              >
                <option value="">All actions</option>
                {ACTIVITY_ACTIONS.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1 sm:col-span-3">
              <label htmlFor="audit-actor" className="text-xs font-medium">
                Actor filter
              </label>
              <select
                id="audit-actor"
                name="actorUserId"
                defaultValue={params.actorUserId ?? ""}
                className="field-input"
              >
                <option value="">All actors</option>
                {directory.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} ({m.email})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
            <div className="flex flex-col gap-1 sm:col-span-4">
              <label htmlFor="audit-from" className="text-xs font-medium">
                From date (UTC)
              </label>
              <input
                id="audit-from"
                name="dateFrom"
                type="date"
                defaultValue={params.dateFrom ?? ""}
                className="field-input tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-4">
              <label htmlFor="audit-to" className="text-xs font-medium">
                To date (UTC)
              </label>
              <input
                id="audit-to"
                name="dateTo"
                type="date"
                defaultValue={params.dateTo ?? ""}
                className="field-input tabular-nums"
              />
            </div>

            <div className="flex items-center gap-3 sm:col-span-4">
              <button type="submit" className="btn-primary flex-1">
                Apply filters
              </button>
              {hasActiveFilters ? (
                <Link href="/activity-logs" className="btn-secondary text-sm">
                  Clear
                </Link>
              ) : null}
            </div>
          </div>
        </form>
      </search>

      <section aria-labelledby="audit-results-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="audit-results-heading"
            className="m-0 text-base font-semibold"
          >
            Audit events ({auditPage.total})
          </h2>
          <p
            className="m-0 text-xs tabular-nums"
            style={{ color: "var(--text-muted)" }}
          >
            Page {auditPage.page} of {auditPage.totalPages}
          </p>
        </div>

        {auditPage.items.length === 0 ? (
          <div
            className="rounded-lg p-8 text-center text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No activity log entries match the selected criteria.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="audit-table-caption"
            className="table-scroll-region"
          >
            <table className="data-table">
              <caption id="audit-table-caption" className="visually-hidden">
                Organization security and governance activity logs
              </caption>
              <thead>
                <tr>
                  <th scope="col">Timestamp (UTC)</th>
                  <th scope="col">Action</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Entity</th>
                  <th scope="col">Metadata</th>
                  <th scope="col">Correlation ID</th>
                </tr>
              </thead>
              <tbody>
                {auditPage.items.map((item) => (
                  <tr key={item.id}>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {item.createdAt.toISOString().slice(0, 19).replace("T", " ")}
                    </td>
                    <th scope="row" className="whitespace-nowrap font-mono text-xs font-semibold">
                      {item.action}
                    </th>
                    <td className="text-xs">
                      <span className="block font-medium">
                        {item.actorName ?? "System"}
                      </span>
                      {item.actorEmail ? (
                        <span style={{ color: "var(--text-muted)" }}>
                          {item.actorEmail}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs">
                      {item.entityType}:{item.entityId.slice(0, 16)}
                    </td>
                    <td className="max-w-xs font-mono text-xs">
                      <code className="block overflow-x-auto whitespace-pre-wrap break-all">
                        {JSON.stringify(item.metadata)}
                      </code>
                    </td>
                    <td
                      className="whitespace-nowrap font-mono text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {item.correlationId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {auditPage.totalPages > 1 ? (
          <nav
            aria-label="Activity log pagination"
            className="flex items-center justify-between pt-2"
          >
            {auditPage.page > 1 ? (
              <Link
                href={buildAuditPageHref(params, auditPage.page - 1)}
                className="btn-secondary text-xs"
              >
                Previous page
              </Link>
            ) : (
              <span />
            )}
            {auditPage.page < auditPage.totalPages ? (
              <Link
                href={buildAuditPageHref(params, auditPage.page + 1)}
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
