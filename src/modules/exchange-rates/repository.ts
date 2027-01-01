import { and, count, desc, eq, gte, lte, or } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import { exchangeRates, user } from "@/db/schema";

export interface InsertExchangeRateInput {
  organizationId: string;
  baseCurrency: string;
  quoteCurrency: string;
  canonicalRate: string;
  effectiveAt: Date;
  rateSource: string;
  notes?: string | null;
  createdBy: string | null;
}

export interface ExchangeRateFilterInput {
  organizationId: string;
  currency?: string;
  baseCurrency?: string;
  quoteCurrency?: string;
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
  pageSize?: number;
}

export interface ExchangeRateLedgerItem {
  id: string;
  organizationId: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  effectiveAt: Date;
  rateSource: string;
  notes: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdByEmail: string | null;
  createdAt: Date;
}

/**
 * Append-only Exchange Rate Ledger Repository.
 * Exposes ONLY insert and query operations. Historical rows are never updated or deleted.
 * Corrections must insert a new row with a newer `effectiveAt` timestamp.
 */
export async function insertExchangeRateRow(
  input: InsertExchangeRateInput,
  executor: DbExecutor = getDb(),
) {
  const [inserted] = await executor
    .insert(exchangeRates)
    .values({
      organizationId: input.organizationId,
      baseCurrency: input.baseCurrency,
      quoteCurrency: input.quoteCurrency,
      rate: input.canonicalRate,
      effectiveAt: input.effectiveAt,
      rateSource: input.rateSource,
      notes: input.notes ?? null,
      createdBy: input.createdBy,
    })
    .returning();

  return inserted!;
}

export async function queryExchangeRateRows(
  filter: ExchangeRateFilterInput,
  executor: DbExecutor = getDb(),
): Promise<{
  items: ExchangeRateLedgerItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [eq(exchangeRates.organizationId, filter.organizationId)];

  if (filter.currency) {
    const code = filter.currency.toUpperCase();
    conditions.push(
      or(
        eq(exchangeRates.baseCurrency, code),
        eq(exchangeRates.quoteCurrency, code),
      )!,
    );
  }

  if (filter.baseCurrency) {
    conditions.push(
      eq(exchangeRates.baseCurrency, filter.baseCurrency.toUpperCase()),
    );
  }

  if (filter.quoteCurrency) {
    conditions.push(
      eq(exchangeRates.quoteCurrency, filter.quoteCurrency.toUpperCase()),
    );
  }

  if (filter.dateFrom) {
    conditions.push(gte(exchangeRates.effectiveAt, filter.dateFrom));
  }

  if (filter.dateTo) {
    conditions.push(lte(exchangeRates.effectiveAt, filter.dateTo));
  }

  const whereClause = and(...conditions);

  const [countRow] = await executor
    .select({ value: count() })
    .from(exchangeRates)
    .where(whereClause);

  const total = Number(countRow?.value ?? 0);

  const rows = await executor
    .select({
      id: exchangeRates.id,
      organizationId: exchangeRates.organizationId,
      baseCurrency: exchangeRates.baseCurrency,
      quoteCurrency: exchangeRates.quoteCurrency,
      rate: exchangeRates.rate,
      effectiveAt: exchangeRates.effectiveAt,
      rateSource: exchangeRates.rateSource,
      notes: exchangeRates.notes,
      createdBy: exchangeRates.createdBy,
      createdByName: user.name,
      createdByEmail: user.email,
      createdAt: exchangeRates.createdAt,
    })
    .from(exchangeRates)
    .leftJoin(user, eq(exchangeRates.createdBy, user.id))
    .where(whereClause)
    .orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.createdAt))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function findLatestEffectiveRate(
  params: {
    organizationId: string;
    baseCurrency: string;
    quoteCurrency: string;
    asOf?: Date;
  },
  executor: DbExecutor = getDb(),
) {
  const asOf = params.asOf ?? new Date();
  const rows = await executor
    .select()
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.organizationId, params.organizationId),
        eq(exchangeRates.baseCurrency, params.baseCurrency.toUpperCase()),
        eq(exchangeRates.quoteCurrency, params.quoteCurrency.toUpperCase()),
        lte(exchangeRates.effectiveAt, asOf),
      ),
    )
    .orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.createdAt))
    .limit(1);

  return rows[0] ?? null;
}
