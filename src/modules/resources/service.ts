import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  customers,
  DIGITAL_ACCOUNT_STATUSES,
  digitalAccounts,
  type DigitalAccountStatus,
  type OrganizationRole,
  plans,
  products,
  resourceAllocations,
  subscriptions,
} from "@/db/schema";
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
} from "@/lib/credential-vault";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import { parseMajorToMinorUnits } from "@/modules/currency";
import { postAccountTransactionAtomic } from "@/modules/finance/ledger";
import { assertRolePermission } from "@/modules/rbac/permissions";

export function deriveAccountCapacityStatus(
  seatCapacity: number,
  occupiedSeats: number,
  currentStatus: DigitalAccountStatus,
): DigitalAccountStatus {
  if (
    currentStatus === "suspended" ||
    currentStatus === "expired" ||
    currentStatus === "archived"
  ) {
    return currentStatus;
  }
  if (occupiedSeats <= 0) return "available";
  if (occupiedSeats >= seatCapacity) return "fully_allocated";
  return "partially_allocated";
}

function mapPgConflictError(error: unknown, fallbackMessage: string): never {
  const cause =
    error instanceof Error && "cause" in error && error.cause instanceof Error
      ? (error.cause as Error & { code?: string; constraint?: string })
      : null;
  const msg = `${error instanceof Error ? error.message : ""} ${cause?.message ?? ""}`;
  if (cause?.code === "23505" || msg.includes("duplicate key")) {
    throw new ConflictError(fallbackMessage);
  }
  throw error;
}

export const createDigitalAccountSchema = z.object({
  productId: z.string().uuid(),
  planId: z.string().uuid().optional().nullable(),
  accountIdentifier: z.string().trim().min(2).max(160),
  label: z.string().trim().min(2).max(140),
  providerName: z.string().trim().max(120).optional().nullable(),
  seatCapacity: z.number().int().min(1).max(500).default(1),
  financialAccountId: z.string().uuid().optional().nullable(),
  supplierId: z.string().uuid().optional().nullable(),
  purchaseCostMajor: z.string().trim().optional().nullable(),
  purchaseCurrency: z.string().trim().length(3).optional().nullable(),
  purchasedAt: z.string().trim().optional().nullable(),
  expiresAt: z.string().trim().optional().nullable(),
  credentialsPlaintext: z.string().max(4000).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export async function createDigitalAccount(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof createDigitalAccountSchema>;
  encryptionKeyOverride?: string;
}) {
  assertRolePermission(params.actorRole, { resources: ["create"] });
  const parsed = createDigitalAccountSchema.parse(params.input);

  const encryptedCredentials =
    parsed.credentialsPlaintext && parsed.credentialsPlaintext.length > 0
      ? encryptCredentialSecret(
          parsed.credentialsPlaintext,
          params.encryptionKeyOverride,
        )
      : null;

  let purchaseCostMinor: bigint | null = null;
  let purchaseCurrency: string | null = null;
  if (parsed.purchaseCostMajor && parsed.purchaseCurrency) {
    purchaseCurrency = parsed.purchaseCurrency.toUpperCase();
    purchaseCostMinor = parseMajorToMinorUnits(
      parsed.purchaseCostMajor,
      purchaseCurrency,
    );
  }

  try {
    return await withTransaction(async (tx) => {
      const [prod] = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.organizationId, params.organizationId),
            eq(products.id, parsed.productId),
          ),
        )
        .limit(1);
      if (!prod) {
        throw new NotFoundError("Product not found in this organization.");
      }

      if (parsed.planId) {
        const [pl] = await tx
          .select({ id: plans.id })
          .from(plans)
          .where(
            and(
              eq(plans.organizationId, params.organizationId),
              eq(plans.id, parsed.planId),
            ),
          )
          .limit(1);
        if (!pl) {
          throw new NotFoundError("Plan not found in this organization.");
        }
      }

      const purchasedAt = parsed.purchasedAt ? new Date(parsed.purchasedAt) : new Date();
      const [created] = await tx
        .insert(digitalAccounts)
        .values({
          organizationId: params.organizationId,
          productId: parsed.productId,
          planId: parsed.planId ?? null,
          accountIdentifier: parsed.accountIdentifier,
          label: parsed.label,
          providerName: parsed.providerName ?? null,
          status: "available",
          seatCapacity: parsed.seatCapacity,
          occupiedSeats: 0,
          encryptedCredentials,
          financialAccountId: parsed.financialAccountId || null,
          supplierId: parsed.supplierId || null,
          purchaseCostMinor,
          purchaseCurrency,
          purchasedAt: parsed.purchasedAt ? purchasedAt : null,
          expiresAt: parsed.expiresAt ? new Date(parsed.expiresAt) : null,
          notes: parsed.notes ?? null,
          createdBy: params.actorUserId,
        })
        .returning({
          id: digitalAccounts.id,
          organizationId: digitalAccounts.organizationId,
          productId: digitalAccounts.productId,
          planId: digitalAccounts.planId,
          accountIdentifier: digitalAccounts.accountIdentifier,
          label: digitalAccounts.label,
          providerName: digitalAccounts.providerName,
          status: digitalAccounts.status,
          seatCapacity: digitalAccounts.seatCapacity,
          occupiedSeats: digitalAccounts.occupiedSeats,
          financialAccountId: digitalAccounts.financialAccountId,
          supplierId: digitalAccounts.supplierId,
          purchaseCostMinor: digitalAccounts.purchaseCostMinor,
          purchaseCurrency: digitalAccounts.purchaseCurrency,
          purchasedAt: digitalAccounts.purchasedAt,
          expiresAt: digitalAccounts.expiresAt,
          notes: digitalAccounts.notes,
          createdAt: digitalAccounts.createdAt,
          updatedAt: digitalAccounts.updatedAt,
        });

      // Deduct digital account acquisition cost from selected account (asset/resource acquisition, NOT op. expense)
      if (
        parsed.financialAccountId &&
        purchaseCostMinor !== null &&
        purchaseCostMinor > 0n &&
        purchaseCurrency
      ) {
        await postAccountTransactionAtomic(
          {
            organizationId: params.organizationId,
            financialAccountId: parsed.financialAccountId,
            direction: "outflow",
            transactionType: "digital_account_acquisition",
            currency: purchaseCurrency,
            amountMinor: purchaseCostMinor,
            referenceType: "digital_account",
            referenceId: created!.id,
            description: `Digital account acquisition: ${parsed.label} (${parsed.accountIdentifier})`,
            idempotencyKey: `digital_acq:${created!.id}`,
            occurredAt: purchasedAt,
            recordedBy: params.actorUserId,
          },
          tx,
        );
      }

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "digital_account.created",
          entityType: "digital_account",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: {
            accountIdentifier: parsed.accountIdentifier,
            seatCapacity: parsed.seatCapacity,
            hasCredentials: Boolean(encryptedCredentials),
          },
        },
        tx,
      );

      return { ...created!, hasCredentials: Boolean(encryptedCredentials) };
    });
  } catch (error) {
    mapPgConflictError(
      error,
      "A digital account with this identifier already exists in your organization.",
    );
  }
}

export async function listDigitalAccountsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  search?: string;
  status?: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { resources: ["read"] });
  const executor = params.executor ?? getDb();

  const conditions = [eq(digitalAccounts.organizationId, params.organizationId)];
  if (
    params.status &&
    (DIGITAL_ACCOUNT_STATUSES as readonly string[]).includes(params.status)
  ) {
    conditions.push(eq(digitalAccounts.status, params.status));
  }

  const rows = await executor
    .select({
      id: digitalAccounts.id,
      organizationId: digitalAccounts.organizationId,
      productId: digitalAccounts.productId,
      productName: products.name,
      planId: digitalAccounts.planId,
      planName: plans.name,
      accountIdentifier: digitalAccounts.accountIdentifier,
      label: digitalAccounts.label,
      providerName: digitalAccounts.providerName,
      status: digitalAccounts.status,
      seatCapacity: digitalAccounts.seatCapacity,
      occupiedSeats: digitalAccounts.occupiedSeats,
      hasCredentials: sql<boolean>`${digitalAccounts.encryptedCredentials} IS NOT NULL`,
      purchaseCostMinor: digitalAccounts.purchaseCostMinor,
      purchaseCurrency: digitalAccounts.purchaseCurrency,
      expiresAt: digitalAccounts.expiresAt,
      createdAt: digitalAccounts.createdAt,
    })
    .from(digitalAccounts)
    .innerJoin(products, eq(products.id, digitalAccounts.productId))
    .leftJoin(plans, eq(plans.id, digitalAccounts.planId))
    .where(and(...conditions))
    .orderBy(desc(digitalAccounts.createdAt));

  const q = params.search?.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter(
    (r) =>
      r.label.toLowerCase().includes(q) ||
      r.accountIdentifier.toLowerCase().includes(q) ||
      (r.providerName ?? "").toLowerCase().includes(q) ||
      r.productName.toLowerCase().includes(q),
  );
}

export async function getDigitalAccountDetailForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  accountId: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { resources: ["read"] });
  const executor = params.executor ?? getDb();

  const [account] = await executor
    .select({
      id: digitalAccounts.id,
      organizationId: digitalAccounts.organizationId,
      productId: digitalAccounts.productId,
      productName: products.name,
      planId: digitalAccounts.planId,
      planName: plans.name,
      accountIdentifier: digitalAccounts.accountIdentifier,
      label: digitalAccounts.label,
      providerName: digitalAccounts.providerName,
      status: digitalAccounts.status,
      seatCapacity: digitalAccounts.seatCapacity,
      occupiedSeats: digitalAccounts.occupiedSeats,
      hasCredentials: sql<boolean>`${digitalAccounts.encryptedCredentials} IS NOT NULL`,
      purchaseCostMinor: digitalAccounts.purchaseCostMinor,
      purchaseCurrency: digitalAccounts.purchaseCurrency,
      purchasedAt: digitalAccounts.purchasedAt,
      expiresAt: digitalAccounts.expiresAt,
      notes: digitalAccounts.notes,
      createdAt: digitalAccounts.createdAt,
      updatedAt: digitalAccounts.updatedAt,
    })
    .from(digitalAccounts)
    .innerJoin(products, eq(products.id, digitalAccounts.productId))
    .leftJoin(plans, eq(plans.id, digitalAccounts.planId))
    .where(
      and(
        eq(digitalAccounts.organizationId, params.organizationId),
        eq(digitalAccounts.id, params.accountId),
      ),
    )
    .limit(1);

  if (!account) {
    throw new NotFoundError("Digital account not found.");
  }

  const allocations = await executor
    .select({
      id: resourceAllocations.id,
      status: resourceAllocations.status,
      seatLabel: resourceAllocations.seatLabel,
      startsAt: resourceAllocations.startsAt,
      endsAt: resourceAllocations.endsAt,
      releasedAt: resourceAllocations.releasedAt,
      releaseReason: resourceAllocations.releaseReason,
      subscriptionId: resourceAllocations.subscriptionId,
      subscriptionStatus: subscriptions.status,
      customerId: resourceAllocations.customerId,
      customerName: customers.displayName,
      notes: resourceAllocations.notes,
      createdAt: resourceAllocations.createdAt,
    })
    .from(resourceAllocations)
    .innerJoin(subscriptions, eq(subscriptions.id, resourceAllocations.subscriptionId))
    .innerJoin(customers, eq(customers.id, resourceAllocations.customerId))
    .where(
      and(
        eq(resourceAllocations.organizationId, params.organizationId),
        eq(resourceAllocations.digitalAccountId, params.accountId),
      ),
    )
    .orderBy(desc(resourceAllocations.createdAt));

  return { account, allocations };
}

/**
 * Explicitly permission-gated and audited reveal of encrypted credentials.
 * Ordinary list/detail queries never select or decrypt `encrypted_credentials`.
 */
export async function revealDigitalAccountCredentials(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  accountId: string;
  encryptionKeyOverride?: string;
}) {
  assertRolePermission(
    params.actorRole,
    { resources: ["view_credentials"] },
    "Only Owners and Admins can reveal stored account credentials.",
  );

  return withTransaction(async (tx) => {
    const [row] = await tx
      .select({
        id: digitalAccounts.id,
        accountIdentifier: digitalAccounts.accountIdentifier,
        encryptedCredentials: digitalAccounts.encryptedCredentials,
      })
      .from(digitalAccounts)
      .where(
        and(
          eq(digitalAccounts.organizationId, params.organizationId),
          eq(digitalAccounts.id, params.accountId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundError("Digital account not found.");
    }
    if (!row.encryptedCredentials) {
      throw new NotFoundError("No credentials stored for this account.");
    }

    const plaintext = decryptCredentialSecret(
      row.encryptedCredentials,
      params.encryptionKeyOverride,
    );

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "digital_account.credentials_revealed",
        entityType: "digital_account",
        entityId: row.id,
        correlationId: params.correlationId,
        metadata: {
          accountIdentifier: row.accountIdentifier,
        },
      },
      tx,
    );

    return { plaintext };
  });
}

export async function allocateSeatToSubscription(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  digitalAccountId: string;
  subscriptionId: string;
  seatLabel?: string | null;
  endsAt?: string | null;
  notes?: string | null;
}) {
  assertRolePermission(params.actorRole, { resources: ["allocate"] });

  try {
    return await withTransaction(async (tx) => {
      // Row-level lock prevents concurrent over-allocation beyond seat capacity
      const [account] = await tx
        .select()
        .from(digitalAccounts)
        .where(
          and(
            eq(digitalAccounts.organizationId, params.organizationId),
            eq(digitalAccounts.id, params.digitalAccountId),
          ),
        )
        .for("update")
        .limit(1);

      if (!account) {
        throw new NotFoundError("Digital account not found.");
      }
      if (
        account.status === "suspended" ||
        account.status === "expired" ||
        account.status === "archived"
      ) {
        throw new ConflictError(
          `Cannot allocate seat on account in status '${account.status}'.`,
        );
      }
      if (account.occupiedSeats >= account.seatCapacity) {
        throw new ConflictError(
          "This digital account is already at full seat capacity.",
        );
      }

      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.organizationId, params.organizationId),
            eq(subscriptions.id, params.subscriptionId),
          ),
        )
        .limit(1);

      if (!sub) {
        throw new NotFoundError("Subscription not found in this organization.");
      }
      if (sub.status === "canceled") {
        throw new ValidationError(
          "Cannot allocate a resource to a canceled subscription.",
        );
      }
      if (sub.productId !== account.productId) {
        throw new ValidationError(
          "Selected subscription belongs to a different product than this digital account.",
        );
      }

      const [allocation] = await tx
        .insert(resourceAllocations)
        .values({
          organizationId: params.organizationId,
          digitalAccountId: account.id,
          subscriptionId: sub.id,
          customerId: sub.customerId,
          status: "active",
          seatLabel: params.seatLabel ?? null,
          endsAt: params.endsAt ? new Date(params.endsAt) : sub.currentPeriodEnd,
          notes: params.notes ?? null,
          allocatedBy: params.actorUserId,
        })
        .returning();

      const nextOccupied = account.occupiedSeats + 1;
      const nextStatus = deriveAccountCapacityStatus(
        account.seatCapacity,
        nextOccupied,
        account.status as DigitalAccountStatus,
      );

      await tx
        .update(digitalAccounts)
        .set({
          occupiedSeats: nextOccupied,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(digitalAccounts.id, account.id));

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "resource.allocated",
          entityType: "resource_allocation",
          entityId: allocation!.id,
          correlationId: params.correlationId,
          metadata: {
            digitalAccountId: account.id,
            subscriptionId: sub.id,
            occupiedSeats: nextOccupied,
            seatCapacity: account.seatCapacity,
          },
        },
        tx,
      );

      return allocation!;
    });
  } catch (error) {
    mapPgConflictError(
      error,
      "This subscription already has an active allocation on the selected account.",
    );
  }
}

export async function releaseAllocation(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  allocationId: string;
  reason: string;
}) {
  assertRolePermission(params.actorRole, { resources: ["allocate"] });
  if (!params.reason.trim()) {
    throw new ValidationError("Provide a reason for releasing this allocation.");
  }

  return withTransaction(async (tx) => {
    const [alloc] = await tx
      .select()
      .from(resourceAllocations)
      .where(
        and(
          eq(resourceAllocations.organizationId, params.organizationId),
          eq(resourceAllocations.id, params.allocationId),
        ),
      )
      .for("update")
      .limit(1);

    if (!alloc) {
      throw new NotFoundError("Allocation record not found.");
    }
    if (alloc.status !== "active") {
      throw new ConflictError(
        `Allocation is already in status '${alloc.status}'.`,
      );
    }

    const [account] = await tx
      .select()
      .from(digitalAccounts)
      .where(
        and(
          eq(digitalAccounts.organizationId, params.organizationId),
          eq(digitalAccounts.id, alloc.digitalAccountId),
        ),
      )
      .for("update")
      .limit(1);

    const now = new Date();
    const [updatedAlloc] = await tx
      .update(resourceAllocations)
      .set({
        status: "released",
        releasedAt: now,
        releaseReason: params.reason.trim(),
        updatedAt: now,
      })
      .where(eq(resourceAllocations.id, alloc.id))
      .returning();

    if (account) {
      const nextOccupied = Math.max(0, account.occupiedSeats - 1);
      const nextStatus = deriveAccountCapacityStatus(
        account.seatCapacity,
        nextOccupied,
        account.status as DigitalAccountStatus,
      );
      await tx
        .update(digitalAccounts)
        .set({
          occupiedSeats: nextOccupied,
          status: nextStatus,
          updatedAt: now,
        })
        .where(eq(digitalAccounts.id, account.id));
    }

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "resource.released",
        entityType: "resource_allocation",
        entityId: alloc.id,
        correlationId: params.correlationId,
        metadata: {
          digitalAccountId: alloc.digitalAccountId,
          subscriptionId: alloc.subscriptionId,
          reason: params.reason.trim(),
        },
      },
      tx,
    );

    return updatedAlloc!;
  });
}

export async function listAllocationHistoryForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { resources: ["read"] });
  const executor = params.executor ?? getDb();

  return executor
    .select({
      id: resourceAllocations.id,
      status: resourceAllocations.status,
      seatLabel: resourceAllocations.seatLabel,
      startsAt: resourceAllocations.startsAt,
      endsAt: resourceAllocations.endsAt,
      releasedAt: resourceAllocations.releasedAt,
      releaseReason: resourceAllocations.releaseReason,
      digitalAccountId: resourceAllocations.digitalAccountId,
      accountLabel: digitalAccounts.label,
      accountIdentifier: digitalAccounts.accountIdentifier,
      subscriptionId: resourceAllocations.subscriptionId,
      customerName: customers.displayName,
      createdAt: resourceAllocations.createdAt,
    })
    .from(resourceAllocations)
    .innerJoin(
      digitalAccounts,
      eq(digitalAccounts.id, resourceAllocations.digitalAccountId),
    )
    .innerJoin(customers, eq(customers.id, resourceAllocations.customerId))
    .where(eq(resourceAllocations.organizationId, params.organizationId))
    .orderBy(desc(resourceAllocations.createdAt))
    .limit(200);
}

export async function listAllocatableSubscriptionsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  productId?: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { resources: ["read"] });
  const executor = params.executor ?? getDb();

  const conditions = [
    eq(subscriptions.organizationId, params.organizationId),
    sql`${subscriptions.status} IN ('active', 'past_due', 'paused')`,
    isNull(subscriptions.canceledAt),
  ];
  if (params.productId) {
    conditions.push(eq(subscriptions.productId, params.productId));
  }

  return executor
    .select({
      id: subscriptions.id,
      status: subscriptions.status,
      customerName: customers.displayName,
      productName: products.name,
      planName: plans.name,
    })
    .from(subscriptions)
    .innerJoin(customers, eq(customers.id, subscriptions.customerId))
    .innerJoin(products, eq(products.id, subscriptions.productId))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(and(...conditions))
    .orderBy(desc(subscriptions.createdAt))
    .limit(100);
}
