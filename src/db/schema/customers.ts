import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

export const CUSTOMER_STATUSES = ["active", "inactive", "archived"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    customerCode: text("customer_code").notNull(),
    displayName: text("display_name").notNull(),
    companyName: text("company_name"),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    billingCurrency: varchar("billing_currency", { length: 3 }),
    timezone: text("timezone"),
    status: text("status").notNull().default("active"),
    telegramUsername: text("telegram_username"),
    telegramChatId: text("telegram_chat_id"),
    telegramLinkTokenHash: text("telegram_link_token_hash"),
    telegramTokenExpiresAt: timestamp("telegram_token_expires_at", {
      withTimezone: true,
    }),
    telegramLinkedAt: timestamp("telegram_linked_at", { withTimezone: true }),
    telegramOptIn: boolean("telegram_opt_in").notNull().default(true),
    emailOptIn: boolean("email_opt_in").notNull().default(true),
    notes: text("notes"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("customers_org_code_uq").on(
      table.organizationId,
      table.customerCode,
    ),
    uniqueIndex("customers_org_tg_chat_uq")
      .on(table.organizationId, table.telegramChatId)
      .where(sql`${table.telegramChatId} IS NOT NULL`),
    index("customers_org_email_idx").on(table.organizationId, table.email),
    index("customers_org_phone_idx").on(table.organizationId, table.phone),
    index("customers_org_status_idx").on(
      table.organizationId,
      table.status,
      table.isArchived,
    ),
    index("customers_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    check(
      "customers_status_valid_chk",
      sql`${table.status} IN ('active', 'inactive', 'archived')`,
    ),
    check(
      "customers_billing_currency_len_chk",
      sql`${table.billingCurrency} IS NULL OR char_length(${table.billingCurrency}) = 3`,
    ),
  ],
);
