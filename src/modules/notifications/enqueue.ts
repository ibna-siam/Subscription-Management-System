import { and, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import {
  customers,
  notificationSettings,
  type NotificationEvent,
} from "@/db/schema";
import { enqueueNotificationOutbox } from "./repository";
import {
  buildResponsiveEmailHtml,
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderNotificationTemplate,
} from "./templates";

/**
 * Enqueues email/telegram notifications inside the caller's ACID transaction
 * if enabled by organization settings and recipient opt-in.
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
  const subjectTpl = setting?.subjectTemplate || meta.defaultSubject;
  const bodyTpl = setting?.bodyTemplate || meta.defaultBody;

  const [customer] = await tx
    .select()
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

  if (emailEnabled && customer.email && customer.emailOptIn) {
    const html = buildResponsiveEmailHtml({
      orgName: params.organizationName,
      heading: renderedSubject,
      bodyText: renderedBody,
    });
    const inserted = await enqueueNotificationOutbox(
      {
        organizationId: params.organizationId,
        customerId: customer.id,
        subscriptionId: params.subscriptionId ?? null,
        eventType: params.eventType,
        channel: "email",
        recipient: customer.email,
        subject: renderedSubject,
        bodyText: renderedBody,
        bodyHtml: html,
        idempotencyKey: `${params.organizationId}:${params.eventType}:${params.bucketKey}:email`,
      },
      tx,
    );
    if (inserted) enqueued += 1;
  }

  if (telegramEnabled && customer.telegramChatId && customer.telegramOptIn) {
    const inserted = await enqueueNotificationOutbox(
      {
        organizationId: params.organizationId,
        customerId: customer.id,
        subscriptionId: params.subscriptionId ?? null,
        eventType: params.eventType,
        channel: "telegram",
        recipient: customer.telegramChatId,
        subject: null,
        bodyText: `${renderedSubject}\n\n${renderedBody}`,
        bodyHtml: null,
        idempotencyKey: `${params.organizationId}:${params.eventType}:${params.bucketKey}:telegram`,
      },
      tx,
    );
    if (inserted) enqueued += 1;
  }

  return enqueued;
}
