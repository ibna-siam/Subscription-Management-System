import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { customers } from "./customers";
import { subscriptions } from "./subscriptions";

export const NOTIFICATION_EVENTS = [
  "expiry_7d",
  "expiry_3d",
  "expiry_1d",
  "expiry_today",
  "post_expiry",
  "payment_received",
  "renewal_confirmed",
  "payment_due",
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_CHANNELS = ["email", "telegram"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = [
  "queued",
  "processing",
  "sent",
  "delivered",
  "delayed",
  "bounced",
  "complained",
  "retry_scheduled",
  "failed_permanent",
  "dead_letter",
  "skipped",
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const notificationSettings = pgTable(
  "notification_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    isEnabled: boolean("is_enabled").notNull().default(true),
    offsetDays: integer("offset_days"),
    emailEnabled: boolean("email_enabled").notNull().default(true),
    telegramEnabled: boolean("telegram_enabled").notNull().default(false),
    staffAlertEmail: text("staff_alert_email"),
    staffTelegramChatId: text("staff_telegram_chat_id"),
    subjectTemplate: text("subject_template"),
    bodyTemplate: text("body_template"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("notification_settings_org_event_uq").on(
      table.organizationId,
      table.eventType,
    ),
    check(
      "notification_settings_event_valid_chk",
      sql`${table.eventType} IN ('expiry_7d', 'expiry_3d', 'expiry_1d', 'expiry_today', 'post_expiry', 'payment_received', 'renewal_confirmed', 'payment_due')`,
    ),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, {
      onDelete: "set null",
    }),
    eventType: text("event_type").notNull(),
    channel: text("channel").notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject"),
    bodyText: text("body_text").notNull(),
    bodyHtml: text("body_html"),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull().default("queued"),
    workerId: text("worker_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    providerMessageId: text("provider_message_id"),
    providerStatusCode: integer("provider_status_code"),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("notifications_idempotency_uq").on(table.idempotencyKey),
    index("notifications_claim_idx").on(table.status, table.nextAttemptAt),
    index("notifications_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("notifications_provider_msg_idx").on(table.providerMessageId),
    check(
      "notifications_event_valid_chk",
      sql`${table.eventType} IN ('expiry_7d', 'expiry_3d', 'expiry_1d', 'expiry_today', 'post_expiry', 'payment_received', 'renewal_confirmed', 'payment_due')`,
    ),
    check(
      "notifications_channel_valid_chk",
      sql`${table.channel} IN ('email', 'telegram')`,
    ),
    check(
      "notifications_status_valid_chk",
      sql`${table.status} IN ('queued', 'processing', 'sent', 'delivered', 'delayed', 'bounced', 'complained', 'retry_scheduled', 'failed_permanent', 'dead_letter', 'skipped')`,
    ),
    check(
      "notifications_attempts_valid_chk",
      sql`${table.attemptCount} >= 0 AND ${table.maxAttempts} >= 1`,
    ),
  ],
);
