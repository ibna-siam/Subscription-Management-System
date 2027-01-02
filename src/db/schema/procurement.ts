import { sql } from "drizzle-orm";
import {
  bigint,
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
import { products } from "./catalog";

export const SUPPLIER_TYPES = [
  "digital_provider",
  "physical_supplier",
  "service_provider",
  "other",
] as const;
export type SupplierType = (typeof SUPPLIER_TYPES)[number];

export const SUPPLIER_STATUSES = ["active", "inactive", "archived"] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export const PURCHASE_ORDER_STATUSES = [
  "draft",
  "ordered",
  "partially_received",
  "received",
  "canceled",
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export const PURCHASE_ITEM_TYPES = [
  "physical_stock",
  "digital_account",
  "service",
] as const;
export type PurchaseItemType = (typeof PURCHASE_ITEM_TYPES)[number];

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    supplierCode: text("supplier_code").notNull(),
    name: text("name").notNull(),
    supplierType: text("supplier_type").notNull().default("digital_provider"),
    status: text("status").notNull().default("active"),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    defaultCurrency: varchar("default_currency", { length: 3 }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("suppliers_org_code_uq").on(
      table.organizationId,
      table.supplierCode,
    ),
    index("suppliers_org_status_idx").on(table.organizationId, table.status),
    check(
      "suppliers_type_valid_chk",
      sql`${table.supplierType} IN ('digital_provider', 'physical_supplier', 'service_provider', 'other')`,
    ),
    check(
      "suppliers_status_valid_chk",
      sql`${table.status} IN ('active', 'inactive', 'archived')`,
    ),
  ],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    poNumber: text("po_number").notNull(),
    status: text("status").notNull().default("ordered"),
    currency: varchar("currency", { length: 3 }).notNull(),
    baseCurrencySnapshot: varchar("base_currency_snapshot", {
      length: 3,
    }).notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    totalMinor: bigint("total_minor", { mode: "bigint" }).notNull(),
    totalBaseMinor: bigint("total_base_minor", { mode: "bigint" }).notNull(),
    paidMinor: bigint("paid_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    orderedAt: timestamp("ordered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expectedAt: timestamp("expected_at", { withTimezone: true }),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, {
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
    uniqueIndex("purchase_orders_org_number_uq").on(
      table.organizationId,
      table.poNumber,
    ),
    index("purchase_orders_org_supplier_idx").on(
      table.organizationId,
      table.supplierId,
    ),
    index("purchase_orders_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    check(
      "purchase_orders_status_valid_chk",
      sql`${table.status} IN ('draft', 'ordered', 'partially_received', 'received', 'canceled')`,
    ),
    check(
      "purchase_orders_amounts_valid_chk",
      sql`${table.totalMinor} >= 0 AND ${table.totalBaseMinor} >= 0 AND ${table.paidMinor} >= 0 AND ${table.paidMinor} <= ${table.totalMinor}`,
    ),
    check(
      "purchase_orders_rate_pos_chk",
      sql`${table.exchangeRateToBase} > 0`,
    ),
  ],
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    purchaseOrderId: uuid("purchase_order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    itemType: text("item_type").notNull().default("physical_stock"),
    description: text("description").notNull(),
    quantityOrdered: integer("quantity_ordered").notNull(),
    quantityReceived: integer("quantity_received").notNull().default(0),
    seatCapacityPerUnit: integer("seat_capacity_per_unit")
      .notNull()
      .default(1),
    unitCostMinor: bigint("unit_cost_minor", { mode: "bigint" }).notNull(),
    lineTotalMinor: bigint("line_total_minor", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("purchase_order_items_org_po_idx").on(
      table.organizationId,
      table.purchaseOrderId,
    ),
    check(
      "po_items_type_valid_chk",
      sql`${table.itemType} IN ('physical_stock', 'digital_account', 'service')`,
    ),
    check(
      "po_items_qty_valid_chk",
      sql`${table.quantityOrdered} >= 1 AND ${table.quantityReceived} >= 0 AND ${table.quantityReceived} <= ${table.quantityOrdered} AND ${table.seatCapacityPerUnit} >= 1`,
    ),
    check(
      "po_items_cost_nonneg_chk",
      sql`${table.unitCostMinor} >= 0 AND ${table.lineTotalMinor} >= 0`,
    ),
  ],
);

export const supplierPayments = pgTable(
  "supplier_payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    purchaseOrderId: uuid("purchase_order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "restrict" }),
    financialAccountId: uuid("financial_account_id"),
    paymentReference: text("payment_reference"),
    idempotencyKey: text("idempotency_key"),
    paymentMethod: text("payment_method").notNull(),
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
    uniqueIndex("supplier_payments_org_idem_uq")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("supplier_payments_org_po_idx").on(
      table.organizationId,
      table.purchaseOrderId,
    ),
    index("supplier_payments_org_supplier_idx").on(
      table.organizationId,
      table.supplierId,
    ),
    check(
      "supplier_payments_method_valid_chk",
      sql`${table.paymentMethod} IN ('cash', 'bank_transfer', 'mfs', 'card', 'other')`,
    ),
    check(
      "supplier_payments_amount_pos_chk",
      sql`${table.amountMinor} > 0 AND ${table.amountBaseMinor} >= 0`,
    ),
    check(
      "supplier_payments_rate_pos_chk",
      sql`${table.exchangeRateToBase} > 0`,
    ),
  ],
);
