import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  NOTIFICATION_EVENTS,
  notificationSettings,
  notifications,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationStatus,
  type OrganizationRole,
} from "@/db/schema";
import { NotFoundError, ValidationError, ConflictError } from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import { assertRolePermission } from "@/modules/rbac/permissions";
import {
  ensureDefaultNotificationSettings,
  listNotificationsRepo,
} from "./repository";

const updateSettingSchema = z.object({
  eventType: z.enum(NOTIFICATION_EVENTS),
  isEnabled: z.boolean(),
  offsetDays: z.coerce.number().int().min(-60).max(60).nullable().optional(),
  emailEnabled: z.boolean(),
  telegramEnabled: z.boolean(),
  staffAlertEmail: z
    .string()
    .trim()
    .email("Provide a valid staff alert email.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v.toLowerCase() : null)),
  staffTelegramChatId: z
    .string()
    .trim()
    .max(64)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  subjectTemplate: z
    .string()
    .trim()
    .max(200)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  bodyTemplate: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
});

export async function getNotificationSettingsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { settings: ["read"] });
  return ensureDefaultNotificationSettings(
    params.organizationId,
    params.executor ?? getDb(),
  );
}

export async function updateNotificationSettingForTenant(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });

  const parsed = updateSettingSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid notification setting.",
    );
  }

  return withTransaction(async (tx) => {
    await ensureDefaultNotificationSettings(params.organizationId, tx);

    const [updated] = await tx
      .update(notificationSettings)
      .set({
        isEnabled: parsed.data.isEnabled,
        offsetDays: parsed.data.offsetDays ?? null,
        emailEnabled: parsed.data.emailEnabled,
        telegramEnabled: parsed.data.telegramEnabled,
        staffAlertEmail: parsed.data.staffAlertEmail,
        staffTelegramChatId: parsed.data.staffTelegramChatId,
        subjectTemplate: parsed.data.subjectTemplate,
        bodyTemplate: parsed.data.bodyTemplate,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationSettings.organizationId, params.organizationId),
          eq(notificationSettings.eventType, parsed.data.eventType),
        ),
      )
      .returning();

    if (!updated) {
      throw new NotFoundError("Notification setting not found.");
    }

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "notification_setting.updated",
        entityType: "notification_setting",
        entityId: updated.id,
        correlationId: params.correlationId,
        metadata: {
          eventType: updated.eventType,
          isEnabled: updated.isEnabled,
          emailEnabled: updated.emailEnabled,
          telegramEnabled: updated.telegramEnabled,
          offsetDays: updated.offsetDays,
        },
      },
      tx,
    );

    return updated;
  });
}

export async function listNotificationHistoryForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  status?: NotificationStatus | "all";
  channel?: NotificationChannel | "all";
  eventType?: NotificationEvent | "all";
  page?: number;
  pageSize?: number;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { settings: ["read"] });
  return listNotificationsRepo(params, params.executor ?? getDb());
}

export async function requeueNotificationForTenant(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  notificationId: string;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });

  return withTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, params.organizationId),
          eq(notifications.id, params.notificationId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Notification record not found in this organization.");
    }
    if (existing.status === "sent" || existing.status === "delivered") {
      throw new ConflictError(
        "Already sent or delivered notifications cannot be requeued.",
      );
    }

    const [updated] = await tx
      .update(notifications)
      .set({
        status: "queued",
        nextAttemptAt: new Date(),
        leaseExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notifications.organizationId, params.organizationId),
          eq(notifications.id, existing.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "notification.requeued",
        entityType: "notification",
        entityId: existing.id,
        correlationId: params.correlationId,
        metadata: { eventType: existing.eventType, channel: existing.channel },
      },
      tx,
    );

    return updated!;
  });
}
