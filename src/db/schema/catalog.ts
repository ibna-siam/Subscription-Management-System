import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

export const PRODUCT_TYPES = [
  "digital_reseller",
  "ai_tool",
  "entertainment",
  "software_license",
  "physical_membership",
  "service",
  "other",
] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const FULFILLMENT_MODES = [
  "manual_provision",
  "seat_assignment",
  "license_key",
  "physical_access",
  "none",
] as const;
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number];

export const BILLING_INTERVALS = ["day", "week", "month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export const RENEWAL_MODES = ["manual", "automated_workflow"] as const;
export type RenewalMode = (typeof RENEWAL_MODES)[number];

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    productType: text("product_type").notNull().default("digital_reseller"),
    fulfillmentMode: text("fulfillment_mode")
      .notNull()
      .default("manual_provision"),
    upstreamProviderName: text("upstream_provider_name"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("products_org_sku_uq").on(table.organizationId, table.sku),
    index("products_org_active_idx").on(table.organizationId, table.isActive),
    check(
      "products_type_valid_chk",
      sql`${table.productType} IN ('digital_reseller', 'ai_tool', 'entertainment', 'software_license', 'physical_membership', 'service', 'other')`,
    ),
    check(
      "products_fulfillment_valid_chk",
      sql`${table.fulfillmentMode} IN ('manual_provision', 'seat_assignment', 'license_key', 'physical_access', 'none')`,
    ),
  ],
);

export const plans = pgTable(
  "plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    billingInterval: text("billing_interval").notNull().default("month"),
    intervalCount: integer("interval_count").notNull().default(1),
    currency: varchar("currency", { length: 3 }).notNull(),
    priceMinor: bigint("price_minor", { mode: "bigint" }).notNull(),
    defaultGracePeriodDays: integer("default_grace_period_days")
      .notNull()
      .default(0),
    defaultRenewalMode: text("default_renewal_mode")
      .notNull()
      .default("automated_workflow"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("plans_org_product_active_idx").on(
      table.organizationId,
      table.productId,
      table.isActive,
    ),
    check(
      "plans_interval_valid_chk",
      sql`${table.billingInterval} IN ('day', 'week', 'month', 'year')`,
    ),
    check("plans_interval_count_pos_chk", sql`${table.intervalCount} >= 1`),
    check("plans_price_nonneg_chk", sql`${table.priceMinor} >= 0`),
    check(
      "plans_grace_nonneg_chk",
      sql`${table.defaultGracePeriodDays} >= 0`,
    ),
    check(
      "plans_currency_len_chk",
      sql`char_length(${table.currency}) = 3`,
    ),
    check(
      "plans_renewal_mode_valid_chk",
      sql`${table.defaultRenewalMode} IN ('manual', 'automated_workflow')`,
    ),
  ],
);
