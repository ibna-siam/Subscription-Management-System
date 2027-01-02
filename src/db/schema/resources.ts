import { sql } from "drizzle-orm";
import {
  bigint,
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
import { organization, user } from "./auth";
import { plans, products } from "./catalog";
import { customers } from "./customers";
import { subscriptions } from "./subscriptions";

export const DIGITAL_ACCOUNT_STATUSES = [
  "available",
  "partially_allocated",
  "fully_allocated",
  "suspended",
  "expired",
  "archived",
] as const;
export type DigitalAccountStatus = (typeof DIGITAL_ACCOUNT_STATUSES)[number];

export const ALLOCATION_STATUSES = [
  "active",
  "released",
  "reassigned",
  "expired",
] as const;
export type AllocationStatus = (typeof ALLOCATION_STATUSES)[number];

export const INVENTORY_STATUSES = [
  "in_stock",
  "low_stock",
  "out_of_stock",
  "archived",
] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export const STOCK_MOVEMENT_TYPES = [
  "receive",
  "issue",
  "adjust",
  "return",
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const digitalAccounts = pgTable(
  "digital_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    planId: uuid("plan_id").references(() => plans.id, {
      onDelete: "set null",
    }),
    accountIdentifier: text("account_identifier").notNull(),
    label: text("label").notNull(),
    providerName: text("provider_name"),
    status: text("status").notNull().default("available"),
    seatCapacity: integer("seat_capacity").notNull().default(1),
    occupiedSeats: integer("occupied_seats").notNull().default(0),
    /** AES-256-GCM envelope (`v1:<iv>:<tag>:<ciphertext>`). Never plaintext. */
    encryptedCredentials: text("encrypted_credentials"),
    financialAccountId: uuid("financial_account_id"),
    supplierId: uuid("supplier_id"),
    purchaseCostMinor: bigint("purchase_cost_minor", { mode: "bigint" }),
    purchaseCurrency: varchar("purchase_currency", { length: 3 }),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    notes: text("notes"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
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
    uniqueIndex("digital_accounts_org_identifier_uq").on(
      table.organizationId,
      table.accountIdentifier,
    ),
    index("digital_accounts_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    index("digital_accounts_org_product_idx").on(
      table.organizationId,
      table.productId,
    ),
    check(
      "digital_accounts_status_valid_chk",
      sql`${table.status} IN ('available', 'partially_allocated', 'fully_allocated', 'suspended', 'expired', 'archived')`,
    ),
    check(
      "digital_accounts_capacity_valid_chk",
      sql`${table.seatCapacity} >= 1 AND ${table.occupiedSeats} >= 0 AND ${table.occupiedSeats} <= ${table.seatCapacity}`,
    ),
    check(
      "digital_accounts_cost_nonneg_chk",
      sql`${table.purchaseCostMinor} IS NULL OR ${table.purchaseCostMinor} >= 0`,
    ),
  ],
);

export const resourceAllocations = pgTable(
  "resource_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    digitalAccountId: uuid("digital_account_id")
      .notNull()
      .references(() => digitalAccounts.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"),
    seatLabel: text("seat_label"),
    startsAt: timestamp("starts_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    releaseReason: text("release_reason"),
    notes: text("notes"),
    allocatedBy: text("allocated_by").references(() => user.id, {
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
    uniqueIndex("resource_allocations_active_sub_acct_uq")
      .on(table.organizationId, table.subscriptionId, table.digitalAccountId)
      .where(sql`${table.status} = 'active'`),
    index("resource_allocations_org_account_idx").on(
      table.organizationId,
      table.digitalAccountId,
      table.status,
    ),
    index("resource_allocations_org_sub_idx").on(
      table.organizationId,
      table.subscriptionId,
    ),
    check(
      "resource_allocations_status_valid_chk",
      sql`${table.status} IN ('active', 'released', 'reassigned', 'expired')`,
    ),
  ],
);

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    unit: text("unit").notNull().default("pcs"),
    quantityOnHand: integer("quantity_on_hand").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
    status: text("status").notNull().default("out_of_stock"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("inventory_items_org_sku_uq").on(
      table.organizationId,
      table.sku,
    ),
    index("inventory_items_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    index("inventory_items_org_product_idx").on(
      table.organizationId,
      table.productId,
    ),
    check(
      "inventory_items_status_valid_chk",
      sql`${table.status} IN ('in_stock', 'low_stock', 'out_of_stock', 'archived')`,
    ),
    check(
      "inventory_items_qty_valid_chk",
      sql`${table.quantityOnHand} >= 0 AND ${table.lowStockThreshold} >= 0`,
    ),
  ],
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    inventoryItemId: uuid("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "restrict" }),
    movementType: text("movement_type").notNull(),
    quantityDelta: integer("quantity_delta").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    reason: text("reason").notNull(),
    recordedBy: text("recorded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stock_movements_org_item_created_idx").on(
      table.organizationId,
      table.inventoryItemId,
      table.createdAt,
    ),
    check(
      "stock_movements_type_valid_chk",
      sql`${table.movementType} IN ('receive', 'issue', 'adjust', 'return')`,
    ),
    check("stock_movements_balance_nonneg_chk", sql`${table.balanceAfter} >= 0`),
    check("stock_movements_delta_nonzero_chk", sql`${table.quantityDelta} <> 0`),
  ],
);
