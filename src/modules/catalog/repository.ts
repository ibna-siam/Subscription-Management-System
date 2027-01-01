import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import { plans, products } from "@/db/schema";

export async function listProductsRepo(
  params: {
    organizationId: string;
    search?: string;
    status?: "active" | "archived" | "all";
    productType?: string;
  },
  executor: DbExecutor = getDb(),
) {
  const conditions = [eq(products.organizationId, params.organizationId)];
  if (params.status === "active") {
    conditions.push(eq(products.isActive, true));
  } else if (params.status === "archived") {
    conditions.push(eq(products.isActive, false));
  }
  if (params.productType && params.productType !== "all") {
    conditions.push(eq(products.productType, params.productType));
  }
  if (params.search?.trim()) {
    const pattern = `%${params.search.trim()}%`;
    conditions.push(
      or(
        ilike(products.name, pattern),
        ilike(products.sku, pattern),
        ilike(products.upstreamProviderName, pattern),
      )!,
    );
  }

  const productRows = await executor
    .select()
    .from(products)
    .where(and(...conditions))
    .orderBy(desc(products.createdAt));

  const planCounts = await executor
    .select({
      productId: plans.productId,
      planCount: count(),
    })
    .from(plans)
    .where(eq(plans.organizationId, params.organizationId))
    .groupBy(plans.productId);

  const countMap = new Map(planCounts.map((r) => [r.productId, Number(r.planCount)]));

  return productRows.map((p) => ({
    ...p,
    planCount: countMap.get(p.id) ?? 0,
  }));
}

export async function getProductByIdRepo(
  organizationId: string,
  productId: string,
  executor: DbExecutor = getDb(),
) {
  const rows = await executor
    .select()
    .from(products)
    .where(
      and(
        eq(products.organizationId, organizationId),
        eq(products.id, productId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function listPlansRepo(
  params: {
    organizationId: string;
    productId?: string;
    includeInactive?: boolean;
  },
  executor: DbExecutor = getDb(),
) {
  const conditions = [eq(plans.organizationId, params.organizationId)];
  if (params.productId) {
    conditions.push(eq(plans.productId, params.productId));
  }
  if (!params.includeInactive) {
    conditions.push(eq(plans.isActive, true));
  }

  return executor
    .select({
      plan: plans,
      productName: products.name,
      productSku: products.sku,
      productType: products.productType,
      fulfillmentMode: products.fulfillmentMode,
      upstreamProviderName: products.upstreamProviderName,
      productIsActive: products.isActive,
    })
    .from(plans)
    .innerJoin(products, eq(plans.productId, products.id))
    .where(and(...conditions))
    .orderBy(desc(plans.createdAt));
}

export async function getPlanByIdRepo(
  organizationId: string,
  planId: string,
  executor: DbExecutor = getDb(),
) {
  const rows = await executor
    .select({
      plan: plans,
      product: products,
    })
    .from(plans)
    .innerJoin(products, eq(plans.productId, products.id))
    .where(and(eq(plans.organizationId, organizationId), eq(plans.id, planId)))
    .limit(1);
  return rows[0] ?? null;
}
