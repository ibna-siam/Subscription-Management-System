import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";

export const INTEGRATION_PROVIDERS = ["resend", "telegram"] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const INTEGRATION_STATUSES = [
  "connected",
  "not_connected",
  "configuration_required",
  "connection_failed",
  "disabled",
  "demo",
] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export interface OrganizationIntegrationConfig {
  // Resend non-secret fields
  senderEmail?: string;
  senderName?: string;
  replyToEmail?: string;
  domainVerified?: boolean;
  apiKeyMode?: "send_only" | "full_access";
  // Telegram non-secret fields
  botUsername?: string;
  botId?: string;
  botFirstName?: string;
  webhookUrl?: string;
  webhookConfigured?: boolean;
  lastTestChatId?: string;
  // General
  label?: string;
}

export const organizationIntegrations = pgTable(
  "organization_integrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    status: text("status").notNull().default("not_connected"),
    isEnabled: boolean("is_enabled").notNull().default(false),
    isDemoSimulated: boolean("is_demo_simulated").notNull().default(false),
    /** AES-256-GCM encrypted API key / bot token. Never plaintext. */
    encryptedSecret: text("encrypted_secret"),
    /** AES-256-GCM encrypted webhook signing secret (optional). */
    encryptedWebhookSecret: text("encrypted_webhook_secret"),
    /** Display-safe masked value, e.g. `re_****4y4r`. */
    maskedSecret: text("masked_secret"),
    config: jsonb("config")
      .$type<OrganizationIntegrationConfig>()
      .notNull()
      .default({}),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    lastTestStatus: text("last_test_status"),
    lastTestError: text("last_test_error"),
    lastDeliveredAt: timestamp("last_delivered_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("org_integrations_org_provider_uq").on(
      table.organizationId,
      table.provider,
    ),
    index("org_integrations_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    check(
      "org_integrations_provider_valid_chk",
      sql`${table.provider} IN ('resend', 'telegram')`,
    ),
    check(
      "org_integrations_status_valid_chk",
      sql`${table.status} IN ('connected', 'not_connected', 'configuration_required', 'connection_failed', 'disabled', 'demo')`,
    ),
  ],
);
