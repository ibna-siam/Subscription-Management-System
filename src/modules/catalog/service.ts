import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  BILLING_INTERVALS,
  FULFILLMENT_MODES,
  PRODUCT_TYPES,
  RENEWAL_MODES,
  plans,
  products,
  type OrganizationRole,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import {
  getCurrencyMetadata,
  parseMajorToMinorUnits,
} from "@/modules/currency";
import { assertRolePermission } from "@/modules/rbac/permissions";
import {
  getPlanByIdRepo,
  getProductByIdRepo,
  listPlansRepo,
  listProductsRepo,
} from "./repository";

const optionalTrimmed = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v && v.length > 0 ? v : null));

export const productInputSchema = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(40)
    .optional()
    .or(z.literal("")),
  name: z.string().trim().min(2, "Product name is required.").max(120),
  description: optionalTrimmed,
  productType: z.enum(PRODUCT_TYPES).default("digital_reseller"),
  fulfillmentMode: z.enum(FULFILLMENT_MODES).default("manual_provision"),
  upstreamProviderName: optionalTrimmed,
});

export const planInputSchema = z.object({
  productId: z.string().uuid("Select a valid product."),
  name: z.string().trim().min(2, "Plan name is required.").max(120),
  description: optionalTrimmed,
  billingInterval: z.enum(BILLING_INTERVALS).default("month"),
  intervalCount: z.coerce.number().int().min(1).max(3650).default(1),
  currency: z.string().trim().min(3).max(3),
  priceMajor: z.string().trim().min(1, "Price is required."),
  defaultGracePeriodDays: z.coerce.number().int().min(0).max(90).default(0),
  defaultRenewalMode: z.enum(RENEWAL_MODES).default("automated_workflow"),
  notes: optionalTrimmed,
});

function formatDurationLabel(interval: string, count: number): string {
  if (count === 1) return `1 ${interval}`;
  return `${count} ${interval}s`;
}

export { formatDurationLabel };

export async function createProduct(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { products: ["create"] });
  const parsed = productInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid product data.");
  }
  const sku =
    parsed.data.sku || `PRD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  try {
    return await withTransaction(async (tx) => {
      const [created] = await tx
        .insert(products)
        .values({
          organizationId: params.organizationId,
          sku,
          name: parsed.data.name,
          description: parsed.data.description,
          productType: parsed.data.productType,
          fulfillmentMode: parsed.data.fulfillmentMode,
          upstreamProviderName: parsed.data.upstreamProviderName,
          isActive: true,
        })
        .returning();

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "product.created",
          entityType: "product",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: { sku: created!.sku, name: created!.name },
        },
        tx,
      );
      return created!;
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg.includes("products_org_sku_uq") || msg.includes("duplicate key")) {
      throw new ConflictError(`Product SKU '${sku}' already exists in this organization.`);
    }
    throw error;
  }
}

export async function updateProduct(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  productId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { products: ["update"] });
  const parsed = productInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid product data.");
  }

  return withTransaction(async (tx) => {
    const existing = await getProductByIdRepo(
      params.organizationId,
      params.productId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Product not found in this organization.");
    }

    const [updated] = await tx
      .update(products)
      .set({
        name: parsed.data.name,
        description: parsed.data.description,
        productType: parsed.data.productType,
        fulfillmentMode: parsed.data.fulfillmentMode,
        upstreamProviderName: parsed.data.upstreamProviderName,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(products.organizationId, params.organizationId),
          eq(products.id, existing.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "product.updated",
        entityType: "product",
        entityId: existing.id,
        correlationId: params.correlationId,
        metadata: { sku: existing.sku, name: updated!.name },
      },
      tx,
    );
    return updated!;
  });
}

export async function setProductActiveState(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  productId: string;
  isActive: boolean;
}) {
  assertRolePermission(params.actorRole, { products: ["archive"] });

  return withTransaction(async (tx) => {
    const existing = await getProductByIdRepo(
      params.organizationId,
      params.productId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Product not found in this organization.");
    }
    const [updated] = await tx
      .update(products)
      .set({ isActive: params.isActive, updatedAt: new Date() })
      .where(
        and(
          eq(products.organizationId, params.organizationId),
          eq(products.id, existing.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: params.isActive ? "product.restored" : "product.archived",
        entityType: "product",
        entityId: existing.id,
        correlationId: params.correlationId,
        metadata: { sku: existing.sku },
      },
      tx,
    );
    return updated!;
  });
}

export async function createPlan(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { products: ["create"] });
  const parsed = planInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid plan data.");
  }

  const currencyMeta = getCurrencyMetadata(parsed.data.currency);
  const priceMinor = parseMajorToMinorUnits(
    parsed.data.priceMajor,
    currencyMeta.code,
  );
  if (priceMinor < 0n) {
    throw new ValidationError("Plan price cannot be negative.");
  }

  return withTransaction(async (tx) => {
    const product = await getProductByIdRepo(
      params.organizationId,
      parsed.data.productId,
      tx,
    );
    if (!product) {
      throw new NotFoundError("Parent product not found in this organization.");
    }

    const [created] = await tx
      .insert(plans)
      .values({
        organizationId: params.organizationId,
        productId: product.id,
        name: parsed.data.name,
        description: parsed.data.description,
        billingInterval: parsed.data.billingInterval,
        intervalCount: parsed.data.intervalCount,
        currency: currencyMeta.code,
        priceMinor,
        defaultGracePeriodDays: parsed.data.defaultGracePeriodDays,
        defaultRenewalMode: parsed.data.defaultRenewalMode,
        notes: parsed.data.notes,
        isActive: true,
      })
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "plan.created",
        entityType: "plan",
        entityId: created!.id,
        correlationId: params.correlationId,
        metadata: {
          productId: product.id,
          name: created!.name,
          currency: created!.currency,
          priceMinor: created!.priceMinor.toString(),
          interval: formatDurationLabel(
            created!.billingInterval,
            created!.intervalCount,
          ),
        },
      },
      tx,
    );

    return created!;
  });
}

export async function updatePlan(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  planId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { products: ["update"] });
  const parsed = planInputSchema.omit({ productId: true }).safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid plan data.");
  }

  const currencyMeta = getCurrencyMetadata(parsed.data.currency);
  const priceMinor = parseMajorToMinorUnits(
    parsed.data.priceMajor,
    currencyMeta.code,
  );
  if (priceMinor < 0n) {
    throw new ValidationError("Plan price cannot be negative.");
  }

  return withTransaction(async (tx) => {
    const existing = await getPlanByIdRepo(
      params.organizationId,
      params.planId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Plan not found in this organization.");
    }

    const [updated] = await tx
      .update(plans)
      .set({
        name: parsed.data.name,
        description: parsed.data.description,
        billingInterval: parsed.data.billingInterval,
        intervalCount: parsed.data.intervalCount,
        currency: currencyMeta.code,
        priceMinor,
        defaultGracePeriodDays: parsed.data.defaultGracePeriodDays,
        defaultRenewalMode: parsed.data.defaultRenewalMode,
        notes: parsed.data.notes,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(plans.organizationId, params.organizationId),
          eq(plans.id, existing.plan.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "plan.updated",
        entityType: "plan",
        entityId: existing.plan.id,
        correlationId: params.correlationId,
        metadata: {
          name: updated!.name,
          previousPriceMinor: existing.plan.priceMinor.toString(),
          newPriceMinor: updated!.priceMinor.toString(),
          currency: updated!.currency,
          note: "Applies only to future sales and renewals; historical snapshots remain unchanged.",
        },
      },
      tx,
    );
    return updated!;
  });
}

export async function setPlanActiveState(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  planId: string;
  isActive: boolean;
}) {
  assertRolePermission(params.actorRole, { products: ["archive"] });
  return withTransaction(async (tx) => {
    const existing = await getPlanByIdRepo(
      params.organizationId,
      params.planId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Plan not found in this organization.");
    }
    const [updated] = await tx
      .update(plans)
      .set({ isActive: params.isActive, updatedAt: new Date() })
      .where(
        and(
          eq(plans.organizationId, params.organizationId),
          eq(plans.id, existing.plan.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: params.isActive ? "plan.restored" : "plan.archived",
        entityType: "plan",
        entityId: existing.plan.id,
        correlationId: params.correlationId,
        metadata: { name: existing.plan.name },
      },
      tx,
    );
    return updated!;
  });
}

export async function listProductsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  search?: string;
  status?: "active" | "archived" | "all";
  productType?: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { products: ["read"] });
  return listProductsRepo(params, params.executor ?? getDb());
}

export async function getProductDetailForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  productId: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { products: ["read"] });
  const executor = params.executor ?? getDb();
  const product = await getProductByIdRepo(
    params.organizationId,
    params.productId,
    executor,
  );
  if (!product) {
    throw new NotFoundError("Product not found in this organization.");
  }
  const productPlans = await listPlansRepo(
    {
      organizationId: params.organizationId,
      productId: product.id,
      includeInactive: true,
    },
    executor,
  );
  return { product, plans: productPlans };
}

export async function listPlansForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  productId?: string;
  includeInactive?: boolean;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { products: ["read"] });
  return listPlansRepo(params, params.executor ?? getDb());
}
