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
import { payments, saleItems, sales } from "./sales";

export const HISTORICAL_PAYMENT_STATUSES = [
  "paid",
  "partially_paid",
  "due",
] as const;
export type HistoricalPaymentStatus =
  (typeof HISTORICAL_PAYMENT_STATUSES)[number];

export const SUBSCRIPTION_STATUSES = [
  "draft",
  "pending_payment",
  "active",
  "past_due",
  "expired",
  "paused",
  "canceled",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const PERIOD_STATUSES = [
  "active",
  "completed",
  "expired",
  "canceled",
] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

export const RENEWAL_EVENT_STATUSES = [
  "pending_confirmation",
  "awaiting_payment",
  "paid",
  "completed",
  "lapsed",
  "canceled",
] as const;
export type RenewalEventStatus = (typeof RENEWAL_EVENT_STATUSES)[number];

export const FULFILLMENT_STATUSES = ["not_required", "pending", "fulfilled"] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    initialSaleItemId: uuid("initial_sale_item_id").references(
      () => saleItems.id,
      { onDelete: "set null" },
    ),
    status: text("status").notNull().default("pending_payment"),
    renewalMode: text("renewal_mode").notNull().default("automated_workflow"),
    currency: varchar("currency", { length: 3 }).notNull(),
    priceMinor: bigint("price_minor", { mode: "bigint" }).notNull(),
    billingInterval: text("billing_interval").notNull().default("month"),
    intervalCount: integer("interval_count").notNull().default(1),
    gracePeriodDays: integer("grace_period_days").notNull().default(0),
    currentPeriodNumber: integer("current_period_number").notNull().default(0),
    currentPeriodStart: timestamp("current_period_start", {
      withTimezone: true,
    }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    graceEndsAt: timestamp("grace_ends_at", { withTimezone: true }),
    billingAnchorDay: integer("billing_anchor_day"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    fulfillmentStatus: text("fulfillment_status").notNull().default("pending"),
    upstreamActionRequired: boolean("upstream_action_required")
      .notNull()
      .default(false),
    upstreamActionNote: text("upstream_action_note"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("subscriptions_org_status_end_idx").on(
      table.organizationId,
      table.status,
      table.currentPeriodEnd,
    ),
    index("subscriptions_org_customer_idx").on(
      table.organizationId,
      table.customerId,
    ),
    check(
      "subscriptions_status_valid_chk",
      sql`${table.status} IN ('draft', 'pending_payment', 'active', 'past_due', 'expired', 'paused', 'canceled')`,
    ),
    check(
      "subscriptions_renewal_mode_valid_chk",
      sql`${table.renewalMode} IN ('manual', 'automated_workflow')`,
    ),
    check(
      "subscriptions_interval_valid_chk",
      sql`${table.billingInterval} IN ('day', 'week', 'month', 'year')`,
    ),
    check(
      "subscriptions_fulfillment_valid_chk",
      sql`${table.fulfillmentStatus} IN ('not_required', 'pending', 'fulfilled')`,
    ),
    check(
      "subscriptions_numbers_valid_chk",
      sql`${table.intervalCount} >= 1 AND ${table.gracePeriodDays} >= 0 AND ${table.priceMinor} >= 0`,
    ),
  ],
);

export const subscriptionPeriods = pgTable(
  "subscription_periods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id").references(() => sales.id, {
      onDelete: "set null",
    }),
    paymentId: uuid("payment_id").references(() => payments.id, {
      onDelete: "set null",
    }),
    periodNumber: integer("period_number").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("active"),
    currency: varchar("currency", { length: 3 }).notNull(),
    priceMinor: bigint("price_minor", { mode: "bigint" }).notNull(),
    baseCurrencySnapshot: varchar("base_currency_snapshot", {
      length: 3,
    }).notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    priceBaseMinor: bigint("price_base_minor", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("subscription_periods_sub_num_uq").on(
      table.subscriptionId,
      table.periodNumber,
    ),
    index("subscription_periods_org_ends_idx").on(
      table.organizationId,
      table.endsAt,
    ),
    check(
      "subscription_periods_status_valid_chk",
      sql`${table.status} IN ('active', 'completed', 'expired', 'canceled')`,
    ),
    check(
      "subscription_periods_range_chk",
      sql`${table.endsAt} > ${table.startsAt}`,
    ),
    check(
      "subscription_periods_num_pos_chk",
      sql`${table.periodNumber} >= 1`,
    ),
  ],
);

export const renewalEvents = pgTable(
  "renewal_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "restrict" }),
    targetPeriodNumber: integer("target_period_number").notNull(),
    renewalSaleId: uuid("renewal_sale_id").references(() => sales.id, {
      onDelete: "set null",
    }),
    triggerSource: text("trigger_source").notNull().default("manual"),
    status: text("status").notNull().default("pending_confirmation"),
    expectedAmountMinor: bigint("expected_amount_minor", {
      mode: "bigint",
    }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    upstreamActionRequired: boolean("upstream_action_required")
      .notNull()
      .default(false),
    followUpNote: text("follow_up_note"),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("renewal_events_sub_target_uq").on(
      table.subscriptionId,
      table.targetPeriodNumber,
    ),
    index("renewal_events_org_status_due_idx").on(
      table.organizationId,
      table.status,
      table.dueAt,
    ),
    check(
      "renewal_events_trigger_valid_chk",
      sql`${table.triggerSource} IN ('manual', 'automated_workflow')`,
    ),
    check(
      "renewal_events_status_valid_chk",
      sql`${table.status} IN ('pending_confirmation', 'awaiting_payment', 'paid', 'completed', 'lapsed', 'canceled')`,
    ),
    check(
      "renewal_events_target_pos_chk",
      sql`${table.targetPeriodNumber} >= 1`,
    ),
  ],
);

/**
 * Append-only record for onboarded historical subscriptions so original sale dates,
 * selling prices, and pre-system payment statuses stay auditable without generating
 * fake cash receipts or double-counting current-period revenue.
 */
export const historicalSubscriptionImports = pgTable(
  "historical_subscription_imports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    originalSaleDate: timestamp("original_sale_date", {
      withTimezone: true,
    }).notNull(),
    sellingPriceMinor: bigint("selling_price_minor", {
      mode: "bigint",
    }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    paymentStatus: text("payment_status").notNull(),
    initialPaidMinor: bigint("initial_paid_minor", {
      mode: "bigint",
    })
      .notNull()
      .default(sql`0`),
    paymentMethod: text("payment_method"),
    idempotencyKey: text("idempotency_key"),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("hist_sub_imports_sub_uq").on(table.subscriptionId),
    uniqueIndex("hist_sub_imports_org_idem_uq")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("hist_sub_imports_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    check(
      "hist_sub_imports_pay_status_chk",
      sql`${table.paymentStatus} IN ('paid', 'partially_paid', 'due')`,
    ),
    check(
      "hist_sub_imports_amounts_chk",
      sql`${table.sellingPriceMinor} >= 0 AND ${table.initialPaidMinor} >= 0 AND ${table.initialPaidMinor} <= ${table.sellingPriceMinor}`,
    ),
  ],
);

/**
 * Append-only audit & adjustment log for authorized renewal date changes.
 * Preserves historical subscription periods immutably while keeping scheduling transparent.
 */
export const renewalDateAdjustments = pgTable(
  "renewal_date_adjustments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "restrict" }),
    periodNumber: integer("period_number").notNull(),
    previousPeriodEnd: timestamp("previous_period_end", {
      withTimezone: true,
    }).notNull(),
    newPeriodEnd: timestamp("new_period_end", {
      withTimezone: true,
    }).notNull(),
    reason: text("reason").notNull(),
    changedBy: text("changed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("ren_date_adj_org_idem_uq")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("ren_date_adj_org_sub_idx").on(
      table.organizationId,
      table.subscriptionId,
      table.createdAt,
    ),
  ],
);
