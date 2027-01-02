import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  HISTORICAL_PAYMENT_STATUSES,
  PAYMENT_METHODS,
  customers,
  digitalAccounts,
  type DigitalAccountStatus,
  historicalSubscriptionImports,
  notifications,
  organization,
  type OrganizationRole,
  payments,
  plans,
  products,
  renewalDateAdjustments,
  renewalEvents,
  resourceAllocations,
  saleItems,
  sales,
  subscriptionPeriods,
  subscriptions,
  type SaleStatus,
  type SubscriptionStatus,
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
import { postAccountTransactionAtomic } from "@/modules/finance/ledger";
import { assertRolePermission } from "@/modules/rbac/permissions";
import { deriveAccountCapacityStatus } from "@/modules/resources/service";
import { resolveFxSnapshot } from "@/modules/sales/service";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const REMINDER_EVENT_TYPES = [
  "expiry_7d",
  "expiry_3d",
  "expiry_1d",
  "expiry_today",
  "post_expiry",
  "payment_due",
] as const;

export function parseUtcCalendarDate(value: string, fieldLabel: string): Date {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ValidationError(`${fieldLabel} is required.`);
  }
  const iso = DATE_ONLY_REGEX.test(trimmed)
    ? `${trimmed}T00:00:00.000Z`
    : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`Provide a valid ${fieldLabel}.`);
  }
  if (DATE_ONLY_REGEX.test(trimmed)) {
    const roundTrip = parsed.toISOString().slice(0, 10);
    if (roundTrip !== trimmed) {
      throw new ValidationError(`${fieldLabel} is not a valid calendar date.`);
    }
  }
  return parsed;
}

function isMissingTableError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : "";
  const causeMsg =
    error instanceof Error &&
    "cause" in error &&
    error.cause instanceof Error
      ? error.cause.message
      : "";
  const combined = `${msg} ${causeMsg}`;
  return combined.includes("42P01") || combined.includes("does not exist");
}

function generateHistoricalSaleNumber(saleDate: Date): string {
  const ymd = saleDate.toISOString().slice(0, 10).replace(/-/g, "");
  return `HIST-${ymd}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export const ALLOWED_EXISTING_SUB_STATUSES = [
  "active",
  "pending_payment",
  "past_due",
  "expired",
  "paused",
  "canceled",
] as const;

export const addExistingSubscriptionSchema = z.object({
  customerId: z.string().uuid("Select a valid customer."),
  productId: z.string().uuid("Select a valid product."),
  planId: z.string().uuid("Select a valid plan."),
  digitalAccountId: z
    .string()
    .uuid("Select a valid digital account.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  seatLabel: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  originalSaleDate: z.string().trim().min(1, "Original sale date is required."),
  sellingPriceMajor: z.string().trim().min(1, "Selling price is required."),
  currency: z.string().trim().length(3, "Currency must be a 3-letter ISO code."),
  manualExchangeRate: z.string().trim().optional(),
  paymentStatus: z.enum(HISTORICAL_PAYMENT_STATUSES),
  initialPaymentAmountMajor: z.string().trim().optional().default("0"),
  paymentMethod: z
    .enum(PAYMENT_METHODS)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  financialAccountId: z
    .string()
    .uuid("Select a valid financial account.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  paymentReference: z
    .string()
    .trim()
    .max(100)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v && v.length > 0 ? v : null)),
  periodStartDate: z.string().trim().min(1, "Current period start date is required."),
  renewalDate: z.string().trim().min(1, "Current renewal date is required."),
  subscriptionStatus: z.enum(ALLOWED_EXISTING_SUB_STATUSES),
  idempotencyKey: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  notes: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

/**
 * Onboards an already-sold historical subscription with separate:
 * - Original Sale Date (`sales.createdAt`/`postedAt` & `historical_subscription_imports.originalSaleDate`)
 * - Current Period Start Date (`subscriptions.currentPeriodStart` & `subscription_periods.startsAt`)
 * - Current Renewal / Period End Date (`subscriptions.currentPeriodEnd` & `subscription_periods.endsAt`)
 *
 * Financial integrity:
 * - Creates a `saleType: "historical_opening"` opening balance record (excluded from current-period revenue).
 * - Creates ZERO fake `payments` rows for previously collected money.
 * - Preserves any unpaid remaining balance as a collectible receivable.
 */
export async function addExistingSubscription(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["create"] });

  const parsed = addExistingSubscriptionSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid existing subscription input.",
    );
  }
  const data = parsed.data;

  if (data.digitalAccountId) {
    assertRolePermission(params.actorRole, { resources: ["allocate"] });
  }

  const originalSaleDate = parseUtcCalendarDate(
    data.originalSaleDate,
    "Original sale date",
  );
  const periodStartDate = parseUtcCalendarDate(
    data.periodStartDate,
    "Current period start date",
  );
  const renewalDate = parseUtcCalendarDate(
    data.renewalDate,
    "Current renewal date",
  );

  if (renewalDate.getTime() <= periodStartDate.getTime()) {
    throw new ValidationError(
      "Current renewal date must be strictly later than the current period start date.",
    );
  }

  const currencyMeta = getCurrencyMetadata(data.currency);
  const sellingPriceMinor = parseMajorToMinorUnits(
    data.sellingPriceMajor,
    currencyMeta.code,
  );
  if (sellingPriceMinor < 0n) {
    throw new ValidationError("Selling price cannot be negative.");
  }

  let initialPaidMinor = 0n;
  if (data.paymentStatus === "paid") {
    initialPaidMinor = sellingPriceMinor;
  } else if (data.paymentStatus === "partially_paid") {
    initialPaidMinor = parseMajorToMinorUnits(
      data.initialPaymentAmountMajor || "0",
      currencyMeta.code,
    );
    if (initialPaidMinor <= 0n || initialPaidMinor >= sellingPriceMinor) {
      throw new ValidationError(
        "For 'Partially Paid', initial payment amount must be greater than 0 and less than the selling price.",
      );
    }
  } else {
    initialPaidMinor = 0n;
  }

  // Respect existing activation rules: unpaid / partially paid subscriptions cannot start as active.
  if (
    data.subscriptionStatus === "active" &&
    data.paymentStatus !== "paid"
  ) {
    throw new ValidationError(
      "Unpaid or partially paid subscriptions cannot be marked Active. Choose 'Pending payment', 'Past due', 'Expired', or 'Canceled'.",
    );
  }

  if (
    data.paymentStatus !== "due" &&
    sellingPriceMinor > 0n &&
    !data.paymentMethod
  ) {
    throw new ValidationError(
      "Select the payment method used for the historical payment.",
    );
  }

  try {
    return await withTransaction(async (tx) => {
      if (data.idempotencyKey) {
        const [dup] = await tx
          .select({ id: historicalSubscriptionImports.id })
          .from(historicalSubscriptionImports)
          .where(
            and(
              eq(historicalSubscriptionImports.organizationId, params.organizationId),
              eq(historicalSubscriptionImports.idempotencyKey, data.idempotencyKey),
            ),
          )
          .limit(1);
        if (dup) {
          throw new ConflictError(
            "Duplicate existing subscription submission blocked by idempotency key.",
          );
        }
      }

      const [org] = await tx
        .select()
        .from(organization)
        .where(eq(organization.id, params.organizationId))
        .limit(1);
      if (!org) throw new NotFoundError("Organization not found.");

      const [customer] = await tx
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.organizationId, params.organizationId),
            eq(customers.id, data.customerId),
          ),
        )
        .limit(1);
      if (!customer) {
        throw new NotFoundError("Customer not found in this organization.");
      }
      if (customer.isArchived) {
        throw new ConflictError(
          "Cannot onboard an existing subscription for an archived customer. Restore the customer first.",
        );
      }

      const [product] = await tx
        .select()
        .from(products)
        .where(
          and(
            eq(products.organizationId, params.organizationId),
            eq(products.id, data.productId),
          ),
        )
        .limit(1);
      if (!product) {
        throw new NotFoundError("Product not found in this organization.");
      }

      const [plan] = await tx
        .select()
        .from(plans)
        .where(
          and(
            eq(plans.organizationId, params.organizationId),
            eq(plans.id, data.planId),
          ),
        )
        .limit(1);
      if (!plan) {
        throw new NotFoundError("Plan not found in this organization.");
      }
      if (plan.productId !== product.id) {
        throw new ValidationError(
          "Selected plan does not belong to the selected product.",
        );
      }

      // Natural duplicate guard against accidentally importing the exact same historical record twice
      const naturalDups = await tx
        .select({ id: subscriptions.id })
        .from(historicalSubscriptionImports)
        .innerJoin(
          subscriptions,
          eq(historicalSubscriptionImports.subscriptionId, subscriptions.id),
        )
        .where(
          and(
            eq(historicalSubscriptionImports.organizationId, params.organizationId),
            eq(subscriptions.customerId, customer.id),
            eq(subscriptions.productId, product.id),
            eq(subscriptions.planId, plan.id),
            eq(historicalSubscriptionImports.originalSaleDate, originalSaleDate),
            eq(subscriptions.currentPeriodStart, periodStartDate),
            eq(subscriptions.currentPeriodEnd, renewalDate),
          ),
        )
        .limit(1);
      if (naturalDups.length > 0) {
        throw new ConflictError(
          "An identical existing subscription with the same customer, product, plan, and dates has already been added.",
        );
      }

      // Lock & validate optional digital account before creating rows
      let lockedAccount: typeof digitalAccounts.$inferSelect | null = null;
      if (data.digitalAccountId) {
        const [acc] = await tx
          .select()
          .from(digitalAccounts)
          .where(
            and(
              eq(digitalAccounts.organizationId, params.organizationId),
              eq(digitalAccounts.id, data.digitalAccountId),
            ),
          )
          .for("update")
          .limit(1);
        if (!acc) {
          throw new NotFoundError("Digital account not found in this organization.");
        }
        if (acc.productId !== product.id) {
          throw new ValidationError(
            "Selected digital account belongs to a different product.",
          );
        }
        if (
          acc.status === "suspended" ||
          acc.status === "expired" ||
          acc.status === "archived"
        ) {
          throw new ConflictError(
            `Cannot allocate seat on account in status '${acc.status}'.`,
          );
        }
        if (acc.occupiedSeats >= acc.seatCapacity) {
          throw new ConflictError(
            "Selected digital account is already at full seat capacity.",
          );
        }
        if (data.subscriptionStatus === "canceled") {
          throw new ValidationError(
            "Cannot allocate a digital account seat to a canceled subscription.",
          );
        }
        lockedAccount = acc;
      }

      const fx = await resolveFxSnapshot(
        {
          organizationId: params.organizationId,
          txCurrency: currencyMeta.code,
          baseCurrency: org.baseCurrency,
          manualRate: data.manualExchangeRate,
          asOf: originalSaleDate,
        },
        tx,
      );
      const totalBaseMinor = fx.convert(sellingPriceMinor);
      const now = new Date();

      const saleStatus: SaleStatus =
        data.paymentStatus === "paid"
          ? "paid"
          : data.paymentStatus === "partially_paid"
            ? "partially_paid"
            : "open";

      const saleNumber = generateHistoricalSaleNumber(originalSaleDate);

      // 1. Historical opening sale record (excluded from current revenue; unpaid balance remains collectible)
      const [createdSale] = await tx
        .insert(sales)
        .values({
          organizationId: params.organizationId,
          customerId: customer.id,
          saleNumber,
          saleType: "historical_opening",
          status: saleStatus,
          currency: currencyMeta.code,
          baseCurrencySnapshot: org.baseCurrency,
          exchangeRateToBase: fx.exchangeRateToBase,
          subtotalMinor: sellingPriceMinor,
          discountMinor: 0n,
          taxMinor: 0n,
          totalMinor: sellingPriceMinor,
          totalBaseMinor,
          paidMinor: initialPaidMinor,
          refundedMinor: 0n,
          notes: data.notes
            ? `[Historical Onboarding] ${data.notes}`
            : "[Historical Onboarding] Existing subscription added without new cash receipt.",
          createdBy: params.actorUserId,
          postedAt: originalSaleDate,
          createdAt: originalSaleDate,
          updatedAt: now,
        })
        .returning();

      const [createdSaleItem] = await tx
        .insert(saleItems)
        .values({
          organizationId: params.organizationId,
          saleId: createdSale!.id,
          productId: product.id,
          planId: plan.id,
          productNameSnapshot: product.name,
          planNameSnapshot: plan.name,
          billingIntervalSnapshot: plan.billingInterval,
          intervalCountSnapshot: plan.intervalCount,
          quantity: 1,
          currency: currencyMeta.code,
          unitPriceMinor: sellingPriceMinor,
          discountMinor: 0n,
          lineTotalMinor: sellingPriceMinor,
          exchangeRateToBase: fx.exchangeRateToBase,
          lineTotalBaseMinor: totalBaseMinor,
          createSubscription: true,
          createdAt: originalSaleDate,
        })
        .returning();

      const graceEndsAt = new Date(
        renewalDate.getTime() + plan.defaultGracePeriodDays * 24 * 60 * 60 * 1000,
      );
      const isResellerUpstream =
        product.fulfillmentMode !== "none" &&
        Boolean(product.upstreamProviderName);

      // 2. Subscription with EXACT user-provided start & renewal dates (never recalculated from today)
      const [createdSub] = await tx
        .insert(subscriptions)
        .values({
          organizationId: params.organizationId,
          customerId: customer.id,
          productId: product.id,
          planId: plan.id,
          initialSaleItemId: createdSaleItem!.id,
          status: data.subscriptionStatus as SubscriptionStatus,
          renewalMode: plan.defaultRenewalMode,
          currency: currencyMeta.code,
          priceMinor: sellingPriceMinor,
          billingInterval: plan.billingInterval,
          intervalCount: plan.intervalCount,
          gracePeriodDays: plan.defaultGracePeriodDays,
          currentPeriodNumber: 1,
          currentPeriodStart: periodStartDate,
          currentPeriodEnd: renewalDate,
          graceEndsAt,
          billingAnchorDay: renewalDate.getUTCDate(),
          pausedAt: data.subscriptionStatus === "paused" ? now : null,
          canceledAt: data.subscriptionStatus === "canceled" ? now : null,
          cancelReason:
            data.subscriptionStatus === "canceled"
              ? data.notes ?? "Imported as canceled"
              : null,
          fulfillmentStatus: lockedAccount
            ? "fulfilled"
            : product.fulfillmentMode === "none"
              ? "not_required"
              : "pending",
          upstreamActionRequired: isResellerUpstream,
          upstreamActionNote: isResellerUpstream
            ? `Manual upstream fulfillment required (${product.upstreamProviderName}).`
            : null,
          notes: data.notes,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const periodStatus =
        data.subscriptionStatus === "canceled"
          ? "canceled"
          : data.subscriptionStatus === "expired"
            ? "expired"
            : "active";

      // 3. Optional real payment record + atomic financial account ledger posting
      let createdPaymentId: string | null = null;
      if (initialPaidMinor > 0n && data.financialAccountId) {
        const paymentBaseMinor = fx.convert(initialPaidMinor);
        const paymentIdemKey = data.idempotencyKey
          ? `hist_pay:${data.idempotencyKey}`
          : `hist_pay:${createdSale!.id}`;
        const [createdPayment] = await tx
          .insert(payments)
          .values({
            organizationId: params.organizationId,
            saleId: createdSale!.id,
            customerId: customer.id,
            subscriptionId: createdSub!.id,
            financialAccountId: data.financialAccountId,
            currency: currencyMeta.code,
            amountMinor: initialPaidMinor,
            settledSaleCurrencyMinor: initialPaidMinor,
            baseCurrencySnapshot: org.baseCurrency,
            exchangeRateToBase: fx.exchangeRateToBase,
            amountBaseMinor: paymentBaseMinor,
            paymentMethod: data.paymentMethod ?? "other",
            paymentReference: data.paymentReference,
            idempotencyKey: paymentIdemKey,
            notes: data.notes
              ? `[Historical Onboarding] ${data.notes}`
              : "[Historical Onboarding] Initial payment recorded.",
            paidAt: originalSaleDate,
            recordedBy: params.actorUserId,
          })
          .returning();

        createdPaymentId = createdPayment!.id;

        await postAccountTransactionAtomic(
          {
            organizationId: params.organizationId,
            financialAccountId: data.financialAccountId,
            direction: "inflow",
            transactionType: "customer_payment",
            currency: currencyMeta.code,
            amountMinor: initialPaidMinor,
            referenceType: "payment",
            referenceId: createdPayment!.id,
            description: `Existing subscription payment for ${saleNumber}${data.paymentReference ? ` (Ref: ${data.paymentReference})` : ""}`,
            idempotencyKey: `payment_in:${createdPayment!.id}`,
            occurredAt: originalSaleDate,
            recordedBy: params.actorUserId,
          },
          tx,
        );
      }

      // 4. Historical Period #1 (linked to paymentId when posted to a financial account)
      await tx.insert(subscriptionPeriods).values({
        organizationId: params.organizationId,
        subscriptionId: createdSub!.id,
        saleId: createdSale!.id,
        paymentId: createdPaymentId,
        periodNumber: 1,
        startsAt: periodStartDate,
        endsAt: renewalDate,
        status: periodStatus,
        currency: currencyMeta.code,
        priceMinor: sellingPriceMinor,
        baseCurrencySnapshot: org.baseCurrency,
        exchangeRateToBase: fx.exchangeRateToBase,
        priceBaseMinor: totalBaseMinor,
        createdAt: now,
      });

      // 4. Append-only historical onboarding metadata
      const [importRecord] = await tx
        .insert(historicalSubscriptionImports)
        .values({
          organizationId: params.organizationId,
          subscriptionId: createdSub!.id,
          saleId: createdSale!.id,
          originalSaleDate,
          sellingPriceMinor,
          currency: currencyMeta.code,
          paymentStatus: data.paymentStatus,
          initialPaidMinor,
          paymentMethod: data.paymentMethod,
          idempotencyKey: data.idempotencyKey,
          notes: data.notes,
          createdBy: params.actorUserId,
          createdAt: now,
        })
        .returning();

      // 5. Optional atomic seat allocation
      let allocationId: string | null = null;
      if (lockedAccount) {
        const [alloc] = await tx
          .insert(resourceAllocations)
          .values({
            organizationId: params.organizationId,
            digitalAccountId: lockedAccount.id,
            subscriptionId: createdSub!.id,
            customerId: customer.id,
            status: "active",
            seatLabel: data.seatLabel,
            startsAt: periodStartDate,
            endsAt: renewalDate,
            notes: "Allocated during existing subscription onboarding",
            allocatedBy: params.actorUserId,
          })
          .returning();
        allocationId = alloc!.id;

        const nextOccupied = lockedAccount.occupiedSeats + 1;
        await tx
          .update(digitalAccounts)
          .set({
            occupiedSeats: nextOccupied,
            status: deriveAccountCapacityStatus(
              lockedAccount.seatCapacity,
              nextOccupied,
              lockedAccount.status as DigitalAccountStatus,
            ),
            updatedAt: now,
          })
          .where(eq(digitalAccounts.id, lockedAccount.id));
      }

      // 6. Audit log
      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "subscription.existing_added",
          entityType: "subscription",
          entityId: createdSub!.id,
          correlationId: params.correlationId,
          metadata: {
            customerId: customer.id,
            productId: product.id,
            planId: plan.id,
            saleNumber,
            originalSaleDate: originalSaleDate.toISOString().slice(0, 10),
            periodStartDate: periodStartDate.toISOString().slice(0, 10),
            renewalDate: renewalDate.toISOString().slice(0, 10),
            paymentStatus: data.paymentStatus,
            sellingPriceMinor: sellingPriceMinor.toString(),
            initialPaidMinor: initialPaidMinor.toString(),
            financialAccountId: data.financialAccountId,
            paymentId: createdPaymentId,
            currency: currencyMeta.code,
            subscriptionStatus: data.subscriptionStatus,
            allocationId,
          },
        },
        tx,
      );

      return {
        subscription: createdSub!,
        sale: createdSale!,
        importRecord: importRecord!,
        paymentId: createdPaymentId,
        allocationId,
      };
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const causeMsg =
      error instanceof Error && "cause" in error && error.cause instanceof Error
        ? error.cause.message
        : "";
    if (
      msg.includes("hist_sub_imports_org_idem_uq") ||
      causeMsg.includes("hist_sub_imports_org_idem_uq")
    ) {
      throw new ConflictError(
        "Duplicate existing subscription submission blocked by idempotency key.",
      );
    }
    throw error;
  }
}

export const updateRenewalDateSchema = z.object({
  subscriptionId: z.string().uuid("Select a valid subscription."),
  newRenewalDate: z.string().trim().min(1, "New renewal date is required."),
  expectedCurrentPeriodEnd: z.string().trim().optional(),
  reason: z
    .string()
    .trim()
    .min(3, "Provide a clear reason for changing the renewal date.")
    .max(500),
  idempotencyKey: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

/**
 * Safely updates the authoritative next renewal date (`subscriptions.currentPeriodEnd`):
 * - Never modifies sales, payments, customer, product, plan, price, or completed periods.
 * - Never creates a new sale, payment, or duplicate subscription period.
 * - Rejects canceled, expired, draft, and pending_payment subscriptions.
 * - Records an immutable adjustment row in `renewal_date_adjustments` + `activity_logs`.
 * - Reconciles pending `renewal_events` (`dueAt`) and marks stale queued reminders as `skipped`.
 * - Does NOT send any immediate notification.
 */
export async function updateSubscriptionRenewalDate(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["update"] });

  const parsed = updateRenewalDateSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid renewal date update input.",
    );
  }
  const data = parsed.data;
  const newRenewalDate = parseUtcCalendarDate(
    data.newRenewalDate,
    "New renewal date",
  );

  try {
    return await withTransaction(async (tx) => {
      if (data.idempotencyKey) {
        const [dup] = await tx
          .select({ id: renewalDateAdjustments.id })
          .from(renewalDateAdjustments)
          .where(
            and(
              eq(renewalDateAdjustments.organizationId, params.organizationId),
              eq(renewalDateAdjustments.idempotencyKey, data.idempotencyKey),
            ),
          )
          .limit(1);
        if (dup) {
          throw new ConflictError(
            "Duplicate renewal date update blocked by idempotency key.",
          );
        }
      }

      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.organizationId, params.organizationId),
            eq(subscriptions.id, data.subscriptionId),
          ),
        )
        .for("update")
        .limit(1);
      if (!sub) {
        throw new NotFoundError("Subscription not found in this organization.");
      }

      if (!["active", "past_due", "paused"].includes(sub.status)) {
        throw new ConflictError(
          `Cannot edit renewal date for a '${sub.status}' subscription. Canceled, expired, or unactivated subscriptions cannot be reactivated via date editing.`,
        );
      }

      if (!sub.currentPeriodEnd) {
        throw new ConflictError(
          "This subscription does not have an active period end date to adjust.",
        );
      }

      // Optimistic concurrency protection against simultaneous edits
      if (data.expectedCurrentPeriodEnd) {
        const currentKey = sub.currentPeriodEnd.toISOString().slice(0, 10);
        const expectedKey = data.expectedCurrentPeriodEnd.slice(0, 10);
        if (currentKey !== expectedKey) {
          throw new ConflictError(
            `Renewal date was already changed to ${currentKey}. Refresh the page and try again.`,
          );
        }
      }

      const prevKey = sub.currentPeriodEnd.toISOString().slice(0, 10);
      const nextKey = newRenewalDate.toISOString().slice(0, 10);
      if (prevKey === nextKey) {
        throw new ValidationError(
          "New renewal date must be different from the current renewal date.",
        );
      }

      if (
        sub.currentPeriodStart &&
        newRenewalDate.getTime() <= sub.currentPeriodStart.getTime()
      ) {
        throw new ValidationError(
          "New renewal date must be strictly later than the current period start date.",
        );
      }

      const now = new Date();
      const nextGraceEndsAt = new Date(
        newRenewalDate.getTime() + sub.gracePeriodDays * 24 * 60 * 60 * 1000,
      );

      // 1. Append-only adjustment history (leaves historical `subscription_periods` untouched)
      const [adjustment] = await tx
        .insert(renewalDateAdjustments)
        .values({
          organizationId: params.organizationId,
          subscriptionId: sub.id,
          periodNumber: sub.currentPeriodNumber,
          previousPeriodEnd: sub.currentPeriodEnd,
          newPeriodEnd: newRenewalDate,
          reason: data.reason,
          changedBy: params.actorUserId,
          idempotencyKey: data.idempotencyKey,
          createdAt: now,
        })
        .returning();

      // 2. Update authoritative renewal scheduling field
      const [updatedSub] = await tx
        .update(subscriptions)
        .set({
          currentPeriodEnd: newRenewalDate,
          graceEndsAt: nextGraceEndsAt,
          billingAnchorDay: newRenewalDate.getUTCDate(),
          updatedAt: now,
        })
        .where(
          and(
            eq(subscriptions.organizationId, params.organizationId),
            eq(subscriptions.id, sub.id),
          ),
        )
        .returning();

      // 3. Reconcile pending renewal_events for the upcoming target period
      const reconciledEvents = await tx
        .update(renewalEvents)
        .set({ dueAt: newRenewalDate })
        .where(
          and(
            eq(renewalEvents.organizationId, params.organizationId),
            eq(renewalEvents.subscriptionId, sub.id),
            eq(renewalEvents.targetPeriodNumber, sub.currentPeriodNumber + 1),
            inArray(renewalEvents.status, [
              "pending_confirmation",
              "awaiting_payment",
            ]),
          ),
        )
        .returning({ id: renewalEvents.id });

      // 4. Mark stale queued/retry_scheduled reminder notifications as superseded (no immediate send!)
      const supersededReminders = await tx
        .update(notifications)
        .set({
          status: "skipped",
          lastError: `Superseded by renewal date change from ${prevKey} to ${nextKey}.`,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(notifications.organizationId, params.organizationId),
            eq(notifications.subscriptionId, sub.id),
            inArray(notifications.eventType, [...REMINDER_EVENT_TYPES]),
            inArray(notifications.status, ["queued", "retry_scheduled"]),
          ),
        )
        .returning({ id: notifications.id });

      // 5. Immutable audit log
      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "subscription.renewal_date_updated",
          entityType: "subscription",
          entityId: sub.id,
          correlationId: params.correlationId,
          metadata: {
            subscriptionId: sub.id,
            previousRenewalDate: prevKey,
            newRenewalDate: nextKey,
            reason: data.reason,
            changedBy: params.actorUserId,
            periodNumber: sub.currentPeriodNumber,
            reconciledRenewalEvents: reconciledEvents.length,
            supersededReminders: supersededReminders.length,
          },
        },
        tx,
      );

      return {
        subscription: updatedSub!,
        adjustment: adjustment!,
        reconciledRenewalEvents: reconciledEvents.length,
        supersededReminders: supersededReminders.length,
      };
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const causeMsg =
      error instanceof Error && "cause" in error && error.cause instanceof Error
        ? error.cause.message
        : "";
    if (
      msg.includes("ren_date_adj_org_idem_uq") ||
      causeMsg.includes("ren_date_adj_org_idem_uq")
    ) {
      throw new ConflictError(
        "Duplicate renewal date update blocked by idempotency key.",
      );
    }
    throw error;
  }
}

export async function getSubscriptionPhase16History(params: {
  organizationId: string;
  subscriptionId: string;
  executor?: DbExecutor;
}) {
  const executor = params.executor ?? getDb();
  try {
    const [imports, adjustments] = await Promise.all([
      executor
        .select()
        .from(historicalSubscriptionImports)
        .where(
          and(
            eq(historicalSubscriptionImports.organizationId, params.organizationId),
            eq(historicalSubscriptionImports.subscriptionId, params.subscriptionId),
          ),
        )
        .limit(1),
      executor
        .select()
        .from(renewalDateAdjustments)
        .where(
          and(
            eq(renewalDateAdjustments.organizationId, params.organizationId),
            eq(renewalDateAdjustments.subscriptionId, params.subscriptionId),
          ),
        )
        .orderBy(desc(renewalDateAdjustments.createdAt)),
    ]);
    return {
      historicalImport: imports[0] ?? null,
      renewalDateAdjustments: adjustments,
      migrationPending: false,
    };
  } catch (error) {
    if (isMissingTableError(error)) {
      return {
        historicalImport: null,
        renewalDateAdjustments: [],
        migrationPending: true,
      };
    }
    throw error;
  }
}

export async function checkPhase16TablesAvailable(
  executor: DbExecutor = getDb(),
): Promise<boolean> {
  try {
    await executor
      .select({ id: historicalSubscriptionImports.id })
      .from(historicalSubscriptionImports)
      .limit(1);
    return true;
  } catch (error) {
    if (isMissingTableError(error)) return false;
    throw error;
  }
}
