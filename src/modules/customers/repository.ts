import { and, asc, count, desc, eq, ilike, or } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import {
  customers,
  payments,
  plans,
  products,
  sales,
  subscriptions,
  type CustomerStatus,
} from "@/db/schema";

export interface CustomerListFilter {
  organizationId: string;
  search?: string;
  status?: CustomerStatus | "all";
  includeArchived?: boolean;
  sortBy?: "name" | "created_at" | "code";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export async function listCustomersRepo(
  filter: CustomerListFilter,
  executor: DbExecutor = getDb(),
) {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [eq(customers.organizationId, filter.organizationId)];

  if (!filter.includeArchived && filter.status !== "archived") {
    conditions.push(eq(customers.isArchived, false));
  }
  if (filter.status && filter.status !== "all") {
    conditions.push(eq(customers.status, filter.status));
  }
  if (filter.search?.trim()) {
    const pattern = `%${filter.search.trim()}%`;
    conditions.push(
      or(
        ilike(customers.displayName, pattern),
        ilike(customers.companyName, pattern),
        ilike(customers.email, pattern),
        ilike(customers.phone, pattern),
        ilike(customers.customerCode, pattern),
      )!,
    );
  }

  const whereClause = and(...conditions);

  const [countRow] = await executor
    .select({ value: count() })
    .from(customers)
    .where(whereClause);
  const total = Number(countRow?.value ?? 0);

  const orderCol =
    filter.sortBy === "name"
      ? customers.displayName
      : filter.sortBy === "code"
        ? customers.customerCode
        : customers.createdAt;
  const orderExpr = filter.sortDir === "asc" ? asc(orderCol) : desc(orderCol);

  const items = await executor
    .select({
      id: customers.id,
      organizationId: customers.organizationId,
      customerCode: customers.customerCode,
      displayName: customers.displayName,
      companyName: customers.companyName,
      email: customers.email,
      phone: customers.phone,
      address: customers.address,
      billingCurrency: customers.billingCurrency,
      timezone: customers.timezone,
      status: customers.status,
      telegramUsername: customers.telegramUsername,
      telegramChatId: customers.telegramChatId,
      telegramLinkedAt: customers.telegramLinkedAt,
      telegramOptIn: customers.telegramOptIn,
      emailOptIn: customers.emailOptIn,
      notes: customers.notes,
      isArchived: customers.isArchived,
      createdAt: customers.createdAt,
      updatedAt: customers.updatedAt,
    })
    .from(customers)
    .where(whereClause)
    .orderBy(orderExpr)
    .limit(pageSize)
    .offset(offset);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getCustomerByIdRepo(
  organizationId: string,
  customerId: string,
  executor: DbExecutor = getDb(),
) {
  const rows = await executor
    .select({
      id: customers.id,
      organizationId: customers.organizationId,
      customerCode: customers.customerCode,
      displayName: customers.displayName,
      companyName: customers.companyName,
      email: customers.email,
      phone: customers.phone,
      address: customers.address,
      billingCurrency: customers.billingCurrency,
      timezone: customers.timezone,
      status: customers.status,
      telegramUsername: customers.telegramUsername,
      telegramChatId: customers.telegramChatId,
      telegramLinkedAt: customers.telegramLinkedAt,
      telegramTokenExpiresAt: customers.telegramTokenExpiresAt,
      telegramOptIn: customers.telegramOptIn,
      emailOptIn: customers.emailOptIn,
      notes: customers.notes,
      isArchived: customers.isArchived,
      createdAt: customers.createdAt,
      updatedAt: customers.updatedAt,
    })
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, organizationId),
        eq(customers.id, customerId),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function findDuplicateCustomersRepo(
  params: {
    organizationId: string;
    email?: string | null;
    phone?: string | null;
    excludeCustomerId?: string;
  },
  executor: DbExecutor = getDb(),
) {
  const matchers = [];
  if (params.email?.trim()) {
    matchers.push(ilike(customers.email, params.email.trim()));
  }
  if (params.phone?.trim()) {
    matchers.push(eq(customers.phone, params.phone.trim()));
  }
  if (matchers.length === 0) return [];

  const rows = await executor
    .select({
      id: customers.id,
      customerCode: customers.customerCode,
      displayName: customers.displayName,
      email: customers.email,
      phone: customers.phone,
    })
    .from(customers)
    .where(and(eq(customers.organizationId, params.organizationId), or(...matchers)!))
    .limit(5);

  return params.excludeCustomerId
    ? rows.filter((r) => r.id !== params.excludeCustomerId)
    : rows;
}

export async function getCustomerHistoryRepo(
  organizationId: string,
  customerId: string,
  executor: DbExecutor = getDb(),
) {
  const [customerSubs, customerSales, customerPayments] = await Promise.all([
    executor
      .select({
        id: subscriptions.id,
        status: subscriptions.status,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        priceMinor: subscriptions.priceMinor,
        currency: subscriptions.currency,
        productName: products.name,
        planName: plans.name,
      })
      .from(subscriptions)
      .innerJoin(products, eq(subscriptions.productId, products.id))
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(
        and(
          eq(subscriptions.organizationId, organizationId),
          eq(subscriptions.customerId, customerId),
        ),
      )
      .orderBy(desc(subscriptions.createdAt)),
    executor
      .select()
      .from(sales)
      .where(
        and(
          eq(sales.organizationId, organizationId),
          eq(sales.customerId, customerId),
        ),
      )
      .orderBy(desc(sales.createdAt)),
    executor
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, organizationId),
          eq(payments.customerId, customerId),
        ),
      )
      .orderBy(desc(payments.paidAt)),
  ]);

  return {
    subscriptions: customerSubs,
    sales: customerSales,
    payments: customerPayments,
  };
}
