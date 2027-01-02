import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { NotificationEvent } from "@/db/schema";
import { getNotificationSettingsForTenant } from "@/modules/notifications/service";
import { DEFAULT_NOTIFICATION_TEMPLATES } from "@/modules/notifications/templates";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { NotificationSettingsClient } from "./notification-settings-client";

export const metadata: Metadata = {
  title: "Admin Alert Settings",
};

export default async function NotificationSettingsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { settings: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const settings = await getNotificationSettingsForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  const rows = settings.map((s) => ({
    eventType: s.eventType,
    label:
      DEFAULT_NOTIFICATION_TEMPLATES[s.eventType as NotificationEvent]?.label ??
      s.eventType,
    isEnabled: s.isEnabled,
    offsetDays: s.offsetDays,
    emailEnabled: s.emailEnabled,
    telegramEnabled: s.telegramEnabled,
    staffAlertEmail: s.staffAlertEmail ?? "",
    staffTelegramChatId: s.staffTelegramChatId ?? "",
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Admin alert settings</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Configure internal staff notifications for renewals, expiries, and
            payments. Automated customer messaging is disabled.
          </p>
        </div>
        <Link href="/notifications" className="btn-secondary text-sm">
          Delivery history
        </Link>
      </div>

      <NotificationSettingsClient
        organizationId={ctx.organization.id}
        canEdit={hasRolePermission(ctx.membership.role, { settings: ["update"] })}
        rows={rows}
      />
    </div>
  );
}
