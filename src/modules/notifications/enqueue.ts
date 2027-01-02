import { and, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import {
  customers,
  notificationSettings,
  type NotificationEvent,
} from "@/db/schema";
import { enqueueNotificationOutbox } from "./repository";
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderEventEmail,
  renderEventTelegram,
  renderNotificationTemplate,
} from "./templates";

/**
 * ADMIN-ONLY NOTIFICATION PIPELINE:
 * Enqueues internal email/telegram alerts inside the caller's ACID transaction
 * strictly for configured organization administrators/staff (`staffAlertEmail`
 * and `staffTelegramChatId`).
 *
 * Automated customer-facing notifications are intentionally DISABLED.
 * Customer email addresses and Telegram chat IDs are NEVER used as recipients.
 */
export async function enqueueDomainEventNotifications(
  params: {
    organizationId: string;
    organizationName: string;
    customerId: string;
    subscriptionId?: string | null;
    eventType: NotificationEvent;
    bucketKey: string;
    variables: Record<string, string | undefined>;
  },
  tx: DbExecutor,
) {
  const [setting] = await tx
    .select()
    .from(notificationSettings)
    .where(
      and(
        eq(notificationSettings.organizationId, params.organizationId),
        eq(notificationSettings.eventType, params.eventType),
      ),
    )
    .limit(1);

  const meta = DEFAULT_NOTIFICATION_TEMPLATES[params.eventType];
  const isEnabled = setting ? setting.isEnabled : true;
  if (!isEnabled) return 0;

  const emailEnabled = setting ? setting.emailEnabled : true;
  const telegramEnabled = setting ? setting.telegramEnabled : false;
  const adminEmail = setting?.staffAlertEmail?.trim() || null;
  const adminTelegramChatId = setting?.staffTelegramChatId?.trim() || null;

  // Hard stop: if no internal staff/admin recipient is configured, do NOT enqueue.
  // Never fall back to customer contact details.
  const canSendAdminEmail = emailEnabled && Boolean(adminEmail);
  const canSendAdminTelegram = telegramEnabled && Boolean(adminTelegramChatId);
  if (!canSendAdminEmail && !canSendAdminTelegram) return 0;

  const subjectTpl = setting?.subjectTemplate || meta.defaultSubject;
  const bodyTpl = setting?.bodyTemplate || meta.defaultBody;

  // Read only customer display name for internal admin alert context (never email/chatId).
  const [customer] = await tx
    .select({
      id: customers.id,
      displayName: customers.displayName,
    })
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, params.organizationId),
        eq(customers.id, params.customerId),
      ),
    )
    .limit(1);

  if (!customer) return 0;

  const mergedVars: Record<string, string | undefined> = {
    customerName: customer.displayName,
    orgName: params.organizationName,
    ...params.variables,
  };

  const renderedSubject = renderNotificationTemplate({
    template: subjectTpl,
    variables: mergedVars,
  });
  const renderedBody = renderNotificationTemplate({
    template: bodyTpl,
    variables: mergedVars,
  });

  let enqueued = 0;

  if (canSendAdminEmail && adminEmail) {
    const emailContent = renderEventEmail({
      eventType: params.eventType,
      orgName: params.organizationName,
      subject: renderedSubject,
      bodyText: renderedBody,
      variables: mergedVars,
    });
    const inserted = await enqueueNotificationOutbox(
      {
        organizationId: params.organizationId,
        customerId: customer.id,
        subscriptionId: params.subscriptionId ?? null,
        eventType: params.eventType,
        channel: "email",
        recipient: adminEmail,
        subject: emailContent.subject,
        bodyText: emailContent.text,
        bodyHtml: emailContent.html,
        idempotencyKey: `${params.organizationId}:${params.eventType}:${params.bucketKey}:admin:email`,
      },
      tx,
    );
    if (inserted) enqueued += 1;
  }

  if (canSendAdminTelegram && adminTelegramChatId) {
    const telegramContent = renderEventTelegram({
      eventType: params.eventType,
      orgName: params.organizationName,
      bodyText: renderedBody,
      variables: mergedVars,
    });
    const inserted = await enqueueNotificationOutbox(
      {
        organizationId: params.organizationId,
        customerId: customer.id,
        subscriptionId: params.subscriptionId ?? null,
        eventType: params.eventType,
        channel: "telegram",
        recipient: adminTelegramChatId,
        subject: renderedSubject,
        bodyText: telegramContent.text,
        bodyHtml: telegramContent.html,
        idempotencyKey: `${params.organizationId}:${params.eventType}:${params.bucketKey}:admin:telegram`,
      },
      tx,
    );
    if (inserted) enqueued += 1;
  }

  return enqueued;
}
