import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { plans, products } from "./catalog";
import { customers } from "./customers";

export const SALE_TYPES = ["initial", "renewal", "historical_opening"] as const;
export type SaleType = (typeof SALE_TYPES)[number];

export const SALE_STATUSES = [
  "draft",
  "open",
  "partially_paid",
  "paid",
  "partially_refunded",
  "refunded",
  "voided",
] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const PAYMENT_METHODS = [
  "cash",
  "bank_transfer",
  "mfs",
  "card",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  "recorded",
  "partially_refunded",
  "refunded",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_STATUSES = ["recorded", "voided"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    saleNumber: text("sale_number").notNull(),
    saleType: text("sale_type").notNull().default("initial"),
    status: text("status").notNull().default("open"),
    currency: varchar("currency", { length: 3 }).notNull(),
    baseCurrencySnapshot: varchar("base_currency_snapshot", {
      length: 3,
    }).notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    subtotalMinor: bigint("subtotal_minor", { mode: "bigint" }).notNull(),
    discountMinor: bigint("discount_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    taxMinor: bigint("tax_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    totalMinor: bigint("total_minor", { mode: "bigint" }).notNull(),
    totalBaseMinor: bigint("total_base_minor", { mode: "bigint" }).notNull(),
    paidMinor: bigint("paid_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    refundedMinor: bigint("refunded_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("sales_org_number_uq").on(
      table.organizationId,
      table.saleNumber,
    ),
    index("sales_org_status_created_idx").on(
      table.organizationId,
      table.status,
      table.createdAt,
    ),
    index("sales_org_customer_idx").on(table.organizationId, table.customerId),
    check(
      "sales_type_valid_chk",
      sql`${table.saleType} IN ('initial', 'renewal', 'historical_opening')`,
    ),
    check(
      "sales_status_valid_chk",
      sql`${table.status} IN ('draft', 'open', 'partially_paid', 'paid', 'partially_refunded', 'refunded', 'voided')`,
    ),
    check("sales_rate_pos_chk", sql`${table.exchangeRateToBase} > 0`),
    check(
      "sales_amounts_nonneg_chk",
      sql`${table.subtotalMinor} >= 0 AND ${table.discountMinor} >= 0 AND ${table.taxMinor} >= 0 AND ${table.totalMinor} >= 0 AND ${table.totalBaseMinor} >= 0 AND ${table.paidMinor} >= 0 AND ${table.refundedMinor} >= 0`,
    ),
    check(
      "sales_currency_len_chk",
      sql`char_length(${table.currency}) = 3 AND char_length(${table.baseCurrencySnapshot}) = 3`,
    ),
  ],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    productNameSnapshot: text("product_name_snapshot").notNull(),
    planNameSnapshot: text("plan_name_snapshot").notNull(),
    billingIntervalSnapshot: text("billing_interval_snapshot").notNull(),
    intervalCountSnapshot: integer("interval_count_snapshot").notNull(),
    quantity: integer("quantity").notNull().default(1),
    currency: varchar("currency", { length: 3 }).notNull(),
    unitPriceMinor: bigint("unit_price_minor", { mode: "bigint" }).notNull(),
    discountMinor: bigint("discount_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    lineTotalMinor: bigint("line_total_minor", { mode: "bigint" }).notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    lineTotalBaseMinor: bigint("line_total_base_minor", {
      mode: "bigint",
    }).notNull(),
    createSubscription: boolean("create_subscription").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("sale_items_org_sale_idx").on(table.organizationId, table.saleId),
    check("sale_items_qty_pos_chk", sql`${table.quantity} >= 1`),
    check(
      "sale_items_amounts_nonneg_chk",
      sql`${table.unitPriceMinor} >= 0 AND ${table.discountMinor} >= 0 AND ${table.lineTotalMinor} >= 0 AND ${table.lineTotalBaseMinor} >= 0`,
    ),
    check("sale_items_rate_pos_chk", sql`${table.exchangeRateToBase} > 0`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    financialAccountId: uuid("financial_account_id"),
    subscriptionId: uuid("subscription_id"),
    renewalEventId: uuid("renewal_event_id"),
    paymentReference: text("payment_reference"),
    idempotencyKey: text("idempotency_key"),
    paymentMethod: text("payment_method").notNull(),
    status: text("status").notNull().default("recorded"),
    currency: varchar("currency", { length: 3 }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    settledSaleCurrencyMinor: bigint("settled_sale_currency_minor", {
      mode: "bigint",
    }).notNull(),
    baseCurrencySnapshot: varchar("base_currency_snapshot", {
      length: 3,
    }).notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    amountBaseMinor: bigint("amount_base_minor", { mode: "bigint" }).notNull(),
    refundedMinor: bigint("refunded_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    notes: text("notes"),
    recordedBy: text("recorded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("payments_org_ref_uq")
      .on(table.organizationId, table.paymentReference)
      .where(sql`${table.paymentReference} IS NOT NULL`),
    uniqueIndex("payments_org_idem_uq")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("payments_org_sale_idx").on(table.organizationId, table.saleId),
    index("payments_org_paid_at_idx").on(table.organizationId, table.paidAt),
    index("payments_org_customer_idx").on(
      table.organizationId,
      table.customerId,
    ),
    check(
      "payments_method_valid_chk",
      sql`${table.paymentMethod} IN ('cash', 'bank_transfer', 'mfs', 'card', 'other')`,
    ),
    check(
      "payments_status_valid_chk",
      sql`${table.status} IN ('recorded', 'partially_refunded', 'refunded')`,
    ),
    check(
      "payments_amounts_pos_chk",
      sql`${table.amountMinor} > 0 AND ${table.settledSaleCurrencyMinor} > 0 AND ${table.amountBaseMinor} >= 0 AND ${table.refundedMinor} >= 0 AND ${table.refundedMinor} <= ${table.amountMinor}`,
    ),
    check("payments_rate_pos_chk", sql`${table.exchangeRateToBase} > 0`),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    financialAccountId: uuid("financial_account_id"),
    refundReference: text("refund_reference"),
    idempotencyKey: text("idempotency_key"),
    status: text("status").notNull().default("recorded"),
    currency: varchar("currency", { length: 3 }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    baseCurrencySnapshot: varchar("base_currency_snapshot", {
      length: 3,
    }).notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    amountBaseMinor: bigint("amount_base_minor", { mode: "bigint" }).notNull(),
    reason: text("reason").notNull(),
    refundedAt: timestamp("refunded_at", { withTimezone: true }).notNull(),
    recordedBy: text("recorded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("refunds_org_ref_uq")
      .on(table.organizationId, table.refundReference)
      .where(sql`${table.refundReference} IS NOT NULL`),
    uniqueIndex("refunds_org_idem_uq")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("refunds_org_payment_idx").on(table.organizationId, table.paymentId),
    index("refunds_org_sale_idx").on(table.organizationId, table.saleId),
    index("refunds_org_refunded_at_idx").on(
      table.organizationId,
      table.refundedAt,
    ),
    check(
      "refunds_status_valid_chk",
      sql`${table.status} IN ('recorded', 'voided')`,
    ),
    check(
      "refunds_amount_pos_chk",
      sql`${table.amountMinor} > 0 AND ${table.amountBaseMinor} >= 0`,
    ),
    check("refunds_rate_pos_chk", sql`${table.exchangeRateToBase} > 0`),
  ],
);
