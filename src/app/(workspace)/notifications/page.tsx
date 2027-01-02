import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { listNotificationHistoryForTenant } from "@/modules/notifications/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";

export const metadata: Metadata = {
  title: "Notification History",
};

export default async function NotificationsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { settings: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const history = await listNotificationHistoryForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
    pageSize: 50,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">
            Notification delivery history
          </h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Internal admin &amp; staff alert delivery log across Resend Email
            and Telegram Bot API. Automated customer messaging is disabled.
          </p>
        </div>
        <Link href="/notifications/settings" className="btn-secondary text-sm">
          Reminder settings
        </Link>
      </div>

      {history.items.length === 0 ? (
        <div className="rounded-lg p-8 text-center text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
          No notifications have been queued yet.
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Notification delivery log">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Created (UTC)</th>
                <th scope="col">Event</th>
                <th scope="col">Channel</th>
                <th scope="col">Recipient</th>
                <th scope="col">Attempts</th>
                <th scope="col">Status</th>
                <th scope="col">Last error</th>
              </tr>
            </thead>
            <tbody>
              {history.items.map((n) => (
                <tr key={n.id}>
                  <td className="font-mono text-xs tabular-nums">
                    {n.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                  <td className="font-mono text-xs">{n.eventType}</td>
                  <td className="text-xs capitalize">{n.channel}</td>
                  <td className="font-mono text-xs">{n.recipient}</td>
                  <td className="tabular-nums text-xs">
                    {n.attemptCount}/{n.maxAttempts}
                  </td>
                  <td><StatusBadge status={n.status} /></td>
                  <td className="max-w-xs truncate text-xs" style={{ color: "var(--text-muted)" }}>
                    {n.lastError ?? "—"}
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
