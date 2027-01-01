import { and, count, desc, eq, sql } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import {
  NOTIFICATION_EVENTS,
  notificationSettings,
  notifications,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationStatus,
} from "@/db/schema";
import { DEFAULT_NOTIFICATION_TEMPLATES } from "./templates";

export interface EnqueueNotificationInput {
  organizationId: string;
  customerId?: string | null;
  subscriptionId?: string | null;
  eventType: NotificationEvent;
  channel: NotificationChannel;
  recipient: string;
  subject?: string | null;
  bodyText: string;
  bodyHtml?: string | null;
  idempotencyKey: string;
  maxAttempts?: number;
}

/**
 * Inserts a notification row into the transactional outbox inside the caller's ACID transaction.
 * Duplicate idempotency keys are silently ignored (`ON CONFLICT DO NOTHING`).
 */
export async function enqueueNotificationOutbox(
  input: EnqueueNotificationInput,
  executor: DbExecutor = getDb(),
) {
  const rows = await executor
    .insert(notifications)
    .values({
      organizationId: input.organizationId,
      customerId: input.customerId ?? null,
      subscriptionId: input.subscriptionId ?? null,
      eventType: input.eventType,
      channel: input.channel,
      recipient: input.recipient.trim(),
      subject: input.subject ?? null,
      bodyText: input.bodyText,
      bodyHtml: input.bodyHtml ?? null,
      idempotencyKey: input.idempotencyKey,
      status: "queued",
      maxAttempts: input.maxAttempts ?? 5,
      nextAttemptAt: new Date(),
    })
    .onConflictDoNothing({ target: notifications.idempotencyKey })
    .returning();

  return rows[0] ?? null;
}

export async function ensureDefaultNotificationSettings(
  organizationId: string,
  executor: DbExecutor = getDb(),
) {
  const existing = await executor
    .select()
    .from(notificationSettings)
    .where(eq(notificationSettings.organizationId, organizationId));

  const existingSet = new Set(existing.map((e) => e.eventType));
  const missing = NOTIFICATION_EVENTS.filter((ev) => !existingSet.has(ev));

  if (missing.length > 0) {
    await executor
      .insert(notificationSettings)
      .values(
        missing.map((ev) => {
          const meta = DEFAULT_NOTIFICATION_TEMPLATES[ev];
          return {
            organizationId,
            eventType: ev,
            isEnabled: true,
            offsetDays: meta.defaultOffsetDays,
            emailEnabled: true,
            telegramEnabled: false,
            subjectTemplate: meta.defaultSubject,
            bodyTemplate: meta.defaultBody,
          };
        }),
      )
      .onConflictDoNothing();
  }

  return executor
    .select()
    .from(notificationSettings)
    .where(eq(notificationSettings.organizationId, organizationId));
}

export async function listNotificationsRepo(
  params: {
    organizationId: string;
    status?: NotificationStatus | "all";
    channel?: NotificationChannel | "all";
    eventType?: NotificationEvent | "all";
    page?: number;
    pageSize?: number;
  },
  executor: DbExecutor = getDb(),
) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [eq(notifications.organizationId, params.organizationId)];
  if (params.status && params.status !== "all") {
    conditions.push(eq(notifications.status, params.status));
  }
  if (params.channel && params.channel !== "all") {
    conditions.push(eq(notifications.channel, params.channel));
  }
  if (params.eventType && params.eventType !== "all") {
    conditions.push(eq(notifications.eventType, params.eventType));
  }

  const whereClause = and(...conditions);
  const [countRow] = await executor
    .select({ value: count() })
    .from(notifications)
    .where(whereClause);
  const total = Number(countRow?.value ?? 0);

  const items = await executor
    .select()
    .from(notifications)
    .where(whereClause)
    .orderBy(desc(notifications.createdAt))
    .limit(pageSize)
    .offset(offset);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/**
 * Atomically claims due or lease-expired notifications using PostgreSQL `FOR UPDATE SKIP LOCKED`.
 * Safe for concurrent serverless workers with zero Redis/BullMQ dependencies.
 */
export async function claimDueNotificationsAtomic(
  params: {
    workerId: string;
    limit: number;
    now?: Date;
    leaseDurationSeconds?: number;
  },
  executor: DbExecutor = getDb(),
) {
  const now = params.now ?? new Date();
  const leaseSeconds = params.leaseDurationSeconds ?? 120;
  const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000);
  const limit = Math.max(1, Math.min(100, params.limit));

  const result = await executor.execute(sql`
    WITH claimed AS (
      SELECT id
      FROM notifications
      WHERE (
        status IN ('queued', 'retry_scheduled')
        AND next_attempt_at <= ${now.toISOString()}::timestamptz
      ) OR (
        status = 'processing'
        AND lease_expires_at IS NOT NULL
        AND lease_expires_at <= ${now.toISOString()}::timestamptz
      )
      ORDER BY next_attempt_at ASC, created_at ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE notifications n
    SET status = 'processing',
        worker_id = ${params.workerId},
        locked_at = ${now.toISOString()}::timestamptz,
        lease_expires_at = ${leaseExpiresAt.toISOString()}::timestamptz,
        attempt_count = n.attempt_count + 1,
        updated_at = ${now.toISOString()}::timestamptz
    FROM claimed
    WHERE n.id = claimed.id
    RETURNING n.*;
  `);

  return (result.rows ?? []) as Array<{
    id: string;
    organization_id: string;
    customer_id: string | null;
    subscription_id: string | null;
    event_type: string;
    channel: NotificationChannel;
    recipient: string;
    subject: string | null;
    body_text: string;
    body_html: string | null;
    idempotency_key: string;
    attempt_count: number;
    max_attempts: number;
  }>;
}
