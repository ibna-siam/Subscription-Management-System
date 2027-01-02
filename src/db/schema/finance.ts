import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { suppliers } from "./procurement";

export const FINANCIAL_ACCOUNT_TYPES = ["cash", "bank", "mfs", "other"] as const;
export type FinancialAccountType = (typeof FINANCIAL_ACCOUNT_TYPES)[number];

export const FINANCIAL_ACCOUNT_STATUSES = ["active", "archived"] as const;
export type FinancialAccountStatus = (typeof FINANCIAL_ACCOUNT_STATUSES)[number];

export const EXPENSE_STATUSES = [
  "unpaid",
  "partially_paid",
  "paid",
  "voided",
] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const ACCOUNT_TX_DIRECTIONS = ["inflow", "outflow"] as const;
export type AccountTxDirection = (typeof ACCOUNT_TX_DIRECTIONS)[number];

export const ACCOUNT_TX_TYPES = [
  "opening_balance",
  "deposit",
  "withdrawal",
  "transfer_in",
  "transfer_out",
  "adjustment",
  "customer_payment",
  "customer_refund",
  "expense_payment",
  "supplier_payment",
  "digital_account_acquisition",
] as const;
export type AccountTxType = (typeof ACCOUNT_TX_TYPES)[number];

export const financialAccounts = pgTable(
  "financial_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    accountType: text("account_type").notNull(),
    institutionName: text("institution_name"),
    accountNumberMasked: text("account_number_masked"),
    currency: text("currency").notNull(),
    openingBalanceMinor: bigint("opening_balance_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    currentBalanceMinor: bigint("current_balance_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    isDefault: boolean("is_default").notNull().default(false),
    status: text("status").notNull().default("active"),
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
    uniqueIndex("fin_accounts_org_name_uq").on(table.organizationId, table.name),
    index("fin_accounts_org_status_idx").on(table.organizationId, table.status),
    check(
      "fin_accounts_type_valid_chk",
      sql`${table.accountType} IN ('cash', 'bank', 'mfs', 'other')`,
    ),
    check(
      "fin_accounts_status_valid_chk",
      sql`${table.status} IN ('active', 'archived')`,
    ),
  ],
);

export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("exp_categories_org_slug_uq").on(
      table.organizationId,
      table.slug,
    ),
  ],
);

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "restrict" }),
    supplierId: uuid("supplier_id").references(() => suppliers.id, {
      onDelete: "set null",
    }),
    financialAccountId: uuid("financial_account_id").references(
      () => financialAccounts.id,
      { onDelete: "set null" },
    ),
    expenseNumber: text("expense_number").notNull(),
    description: text("description").notNull(),
    status: text("status").notNull().default("unpaid"),
    paymentMethod: text("payment_method"),
    currency: text("currency").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    paidMinor: bigint("paid_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    baseCurrencySnapshot: text("base_currency_snapshot").notNull(),
    exchangeRateToBase: numeric("exchange_rate_to_base", {
      precision: 18,
      scale: 8,
    }).notNull(),
    amountBaseMinor: bigint("amount_base_minor", { mode: "bigint" }).notNull(),
    expenseDate: timestamp("expense_date", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    referenceCode: text("reference_code"),
    notes: text("notes"),
    voidReason: text("void_reason"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    recordedBy: text("recorded_by").references(() => user.id, {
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
    uniqueIndex("expenses_org_number_uq").on(
      table.organizationId,
      table.expenseNumber,
    ),
    index("expenses_org_date_idx").on(table.organizationId, table.expenseDate),
    index("expenses_org_status_idx").on(table.organizationId, table.status),
    check(
      "expenses_status_valid_chk",
      sql`${table.status} IN ('unpaid', 'partially_paid', 'paid', 'voided')`,
    ),
    check(
      "expenses_amounts_valid_chk",
      sql`${table.amountMinor} > 0 AND ${table.paidMinor} >= 0 AND ${table.paidMinor} <= ${table.amountMinor}`,
    ),
  ],
);

export const accountTransactions = pgTable(
  "account_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    financialAccountId: uuid("financial_account_id")
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    direction: text("direction").notNull(),
    transactionType: text("transaction_type").notNull(),
    currency: text("currency").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    balanceAfterMinor: bigint("balance_after_minor", {
      mode: "bigint",
    }).notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    transferGroupId: uuid("transfer_group_id"),
    description: text("description").notNull(),
    idempotencyKey: text("idempotency_key"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    recordedBy: text("recorded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("account_tx_org_idem_uq")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("account_tx_org_account_idx").on(
      table.organizationId,
      table.financialAccountId,
      table.occurredAt,
    ),
    index("account_tx_transfer_group_idx").on(table.transferGroupId),
    check(
      "account_tx_direction_chk",
      sql`${table.direction} IN ('inflow', 'outflow')`,
    ),
    check("account_tx_amount_pos_chk", sql`${table.amountMinor} > 0`),
  ],
);
