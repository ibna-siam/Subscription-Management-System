import { sql } from "drizzle-orm";
import {
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";

export const exchangeRates = pgTable(
  "exchange_rates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    baseCurrency: varchar("base_currency", { length: 3 }).notNull(),
    quoteCurrency: varchar("quote_currency", { length: 3 }).notNull(),
    rate: numeric("rate", { precision: 18, scale: 8 }).notNull(),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    rateSource: text("rate_source").notNull().default("manual"),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("exchange_rates_positive_rate_chk", sql`${table.rate} > 0`),
    check(
      "exchange_rates_distinct_currencies_chk",
      sql`${table.baseCurrency} <> ${table.quoteCurrency}`,
    ),
    check(
      "exchange_rates_currency_len_chk",
      sql`char_length(${table.baseCurrency}) = 3 AND char_length(${table.quoteCurrency}) = 3`,
    ),
    uniqueIndex("exchange_rates_org_pair_effective_uq").on(
      table.organizationId,
      table.baseCurrency,
      table.quoteCurrency,
      table.effectiveAt,
    ),
    index("exchange_rates_lookup_idx").on(
      table.organizationId,
      table.baseCurrency,
      table.quoteCurrency,
      table.effectiveAt,
      table.createdAt,
    ),
  ],
);
