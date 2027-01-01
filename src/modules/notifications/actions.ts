"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  type ActionResult,
  actionFailure,
  actionSuccess,
} from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { requireTenantContext } from "@/modules/organizations/context";
import {
  requeueNotificationForTenant,
  updateNotificationSettingForTenant,
} from "./service";

export async function updateNotificationSettingAction(input: {
  expectedOrganizationId?: string;
  eventType: string;
  isEnabled: boolean;
  offsetDays: number | null;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  staffAlertEmail?: string;
  staffTelegramChatId?: string;
  subjectTemplate?: string;
  bodyTemplate?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { settings: ["update"] },
    });
    const updated = await updateNotificationSettingForTenant({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/notifications/settings");
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "notifications" });
  }
}

export async function requeueNotificationAction(input: {
  expectedOrganizationId?: string;
  notificationId: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { settings: ["update"] },
    });
    const updated = await requeueNotificationForTenant({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      notificationId: input.notificationId,
    });
    revalidatePath("/notifications");
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "notifications" });
  }
}
