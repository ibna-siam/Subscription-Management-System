import crypto from "node:crypto";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  PAYMENT_METHODS,
  customers,
  organization,
  payments,
  plans,
  products,
  refunds,
  renewalEvents,
  saleItems,
  sales,
  subscriptionPeriods,
  subscriptions,
  type OrganizationRole,
  type PaymentStatus,
  type SaleStatus,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import {
  convertMinorUnitsWithQuote,
  formatMoneyDisplay,
  getCurrencyMetadata,
  parseExchangeRate,
  parseMajorToMinorUnits,
} from "@/modules/currency";
import { findLatestEffectiveRate } from "@/modules/exchange-rates/repository";
import { postAccountTransactionAtomic } from "@/modules/finance/ledger";
import { enqueueDomainEventNotifications } from "@/modules/notifications/enqueue";
import { assertRolePermission } from "@/modules/rbac/permissions";
import { calculateNextSubscriptionPeriod } from "@/modules/subscriptions/renewal-policy";

function generateSaleNumber(): string {
  const ym = new Date().toISOString().slice(0, 7).replace("-", "");
  return `SAL-${ym}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

export async function resolveFxSnapshot(
  params: {
    organizationId: string;
    txCurrency: string;
    baseCurrency: string;
    manualRate?: string | null;
    asOf?: Date;
  },
  tx: DbExecutor,
): Promise<{ exchangeRateToBase: string; convert: (minor: bigint) => bigint }> {
  const txCode = getCurrencyMetadata(params.txCurrency).code;
  const baseCode = getCurrencyMetadata(params.baseCurrency).code;

  if (txCode === baseCode) {
    return {
      exchangeRateToBase: "1.00000000",
      convert: (minor) => minor,
    };
  }

  if (params.manualRate?.trim()) {
    const parsed = parseExchangeRate(params.manualRate);
    return {
      exchangeRateToBase: parsed.canonicalRate,
      convert: (minor) =>
        convertMinorUnitsWithQuote({
          amountMinor: minor,
          fromCurrency: txCode,
          toCurrency: baseCode,
          quote: {
            baseCurrency: txCode,
            quoteCurrency: baseCode,
            rate: parsed.canonicalRate,
          },
        }),
    };
  }

  const direct = await findLatestEffectiveRate(
    {
      organizationId: params.organizationId,
      baseCurrency: txCode,
      quoteCurrency: baseCode,
      asOf: params.asOf,
    },
    tx,
  );
  if (direct) {
    return {
      exchangeRateToBase: direct.rate,
      convert: (minor) =>
        convertMinorUnitsWithQuote({
          amountMinor: minor,
          fromCurrency: txCode,
          toCurrency: baseCode,
          quote: {
            baseCurrency: direct.baseCurrency,
            quoteCurrency: direct.quoteCurrency,
            rate: direct.rate,
          },
        }),
    };
  }

  const inverse = await findLatestEffectiveRate(
    {
      organizationId: params.organizationId,
      baseCurrency: baseCode,
      quoteCurrency: txCode,
      asOf: params.asOf,
    },
    tx,
  );
  if (inverse) {
    // Store the true directional rate (1 txCurrency = ? baseCurrency) using pure BigInt scaled math
    const parsedInverse = parseExchangeRate(inverse.rate);
    const scale = 100_000_000n;
    const invertedScaled =
      parsedInverse.scaledRate > 0n
        ? (scale * scale + parsedInverse.scaledRate / 2n) / parsedInverse.scaledRate
        : 0n;
    const intPart = invertedScaled / scale;
    const fracPart = (invertedScaled % scale).toString().padStart(8, "0");
    const directionalRate = `${intPart}.${fracPart}`;

    return {
      exchangeRateToBase: directionalRate,
      convert: (minor) =>
        convertMinorUnitsWithQuote({
          amountMinor: minor,
          fromCurrency: txCode,
          toCurrency: baseCode,
          quote: {
            baseCurrency: inverse.baseCurrency,
            quoteCurrency: inverse.quoteCurrency,
            rate: inverse.rate,
          },
        }),
    };
  }

  throw new ValidationError(
    `No exchange rate found between ${txCode} and ${baseCode}. Record one in the Exchange Rate Ledger or provide an explicit conversion rate.`,
  );
}

const saleItemInputSchema = z.object({
  planId: z.string().uuid("Select a valid subscription plan."),
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  unitPriceMajor: z.string().trim().optional(),
  discountMajor: z.string().trim().optional(),
  createSubscription: z.boolean().default(true),
});

export const createSaleSchema = z.object({
  customerId: z.string().uuid("Select a valid customer."),
  currency: z.string().trim().min(3).max(3),
  manualExchangeRate: z.string().trim().optional(),
  taxMajor: z.string().trim().optional(),
  saleType: z.enum(["initial", "renewal"]).default("initial"),
  saveAsDraft: z.boolean().default(false),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  items: z
    .array(saleItemInputSchema)
    .min(1, "Add at least one product plan to the sale."),
});

export async function createSale(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { sales: ["create"] });

  const parsed = createSaleSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid sale input.");
  }

  const data = parsed.data;
  const currencyMeta = getCurrencyMetadata(data.currency);

  return withTransaction(async (tx) => {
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
        "Cannot create a new sale for an archived customer. Restore the customer first.",
      );
    }

    const fx = await resolveFxSnapshot(
      {
        organizationId: params.organizationId,
        txCurrency: currencyMeta.code,
        baseCurrency: org.baseCurrency,
        manualRate: data.manualExchangeRate,
      },
      tx,
    );

    let subtotalMinor = 0n;
    let totalDiscountMinor = 0n;

    const preparedItems: Array<{
      product: typeof products.$inferSelect;
      plan: typeof plans.$inferSelect;
      quantity: number;
      unitPriceMinor: bigint;
      discountMinor: bigint;
      lineTotalMinor: bigint;
      lineTotalBaseMinor: bigint;
      createSubscription: boolean;
    }> = [];

    for (const item of data.items) {
      const rows = await tx
        .select({ plan: plans, product: products })
        .from(plans)
        .innerJoin(products, eq(plans.productId, products.id))
        .where(
          and(
            eq(plans.organizationId, params.organizationId),
            eq(plans.id, item.planId),
          ),
        )
        .limit(1);

      const match = rows[0];
      if (!match) {
        throw new NotFoundError("Selected subscription plan not found in this organization.");
      }

      if (!match.plan.isActive || !match.product.isActive) {
        throw new ConflictError(
          `Cannot sell archived product/plan '${match.product.name} — ${match.plan.name}'.`,
        );
      }

      const unitPriceMinor = item.unitPriceMajor?.trim()
        ? parseMajorToMinorUnits(item.unitPriceMajor, currencyMeta.code)
        : match.plan.currency === currencyMeta.code
          ? match.plan.priceMinor
          : (() => {
              throw new ValidationError(
                `Plan '${match.plan.name}' is priced in ${match.plan.currency}. Provide an explicit unit price in ${currencyMeta.code}.`,
              );
            })();

      const discountMinor = item.discountMajor?.trim()
        ? parseMajorToMinorUnits(item.discountMajor, currencyMeta.code)
        : 0n;

      if (unitPriceMinor < 0n || discountMinor < 0n) {
        throw new ValidationError("Unit price and discount cannot be negative.");
      }

      const grossLine = unitPriceMinor * BigInt(item.quantity);
      if (discountMinor > grossLine) {
        throw new ValidationError("Line discount cannot exceed gross line total.");
      }
      const lineTotalMinor = grossLine - discountMinor;
      const lineTotalBaseMinor = fx.convert(lineTotalMinor);

      subtotalMinor += grossLine;
      totalDiscountMinor += discountMinor;

      preparedItems.push({
        product: match.product,
        plan: match.plan,
        quantity: item.quantity,
        unitPriceMinor,
        discountMinor,
        lineTotalMinor,
        lineTotalBaseMinor,
        createSubscription: item.createSubscription,
      });
    }

    const taxMinor = data.taxMajor?.trim()
      ? parseMajorToMinorUnits(data.taxMajor, currencyMeta.code)
      : 0n;
    if (taxMinor < 0n) {
      throw new ValidationError("Tax cannot be negative.");
    }

    const totalMinor = subtotalMinor - totalDiscountMinor + taxMinor;
    const totalBaseMinor = fx.convert(totalMinor);
    const now = new Date();
    const saleNumber = generateSaleNumber();
    const saleStatus: SaleStatus = data.saveAsDraft ? "draft" : "open";

    const [createdSale] = await tx
      .insert(sales)
      .values({
        organizationId: params.organizationId,
        customerId: customer.id,
        saleNumber,
        saleType: data.saleType,
        status: saleStatus,
        currency: currencyMeta.code,
        baseCurrencySnapshot: org.baseCurrency,
        exchangeRateToBase: fx.exchangeRateToBase,
        subtotalMinor,
        discountMinor: totalDiscountMinor,
        taxMinor,
        totalMinor,
        totalBaseMinor,
        paidMinor: 0n,
        refundedMinor: 0n,
        notes: data.notes,
        createdBy: params.actorUserId,
        postedAt: data.saveAsDraft ? null : now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const createdItems = [];
    const createdSubscriptions = [];

    for (const item of preparedItems) {
      const [insertedItem] = await tx
        .insert(saleItems)
        .values({
          organizationId: params.organizationId,
          saleId: createdSale!.id,
          productId: item.product.id,
          planId: item.plan.id,
          productNameSnapshot: item.product.name,
          planNameSnapshot: item.plan.name,
          billingIntervalSnapshot: item.plan.billingInterval,
          intervalCountSnapshot: item.plan.intervalCount,
          quantity: item.quantity,
          currency: currencyMeta.code,
          unitPriceMinor: item.unitPriceMinor,
          discountMinor: item.discountMinor,
          lineTotalMinor: item.lineTotalMinor,
          exchangeRateToBase: fx.exchangeRateToBase,
          lineTotalBaseMinor: item.lineTotalBaseMinor,
          createSubscription: item.createSubscription,
          createdAt: now,
        })
        .returning();
      createdItems.push(insertedItem!);

      if (item.createSubscription) {
        const isResellerUpstream =
          item.product.fulfillmentMode !== "none" &&
          Boolean(item.product.upstreamProviderName);
        const [sub] = await tx
          .insert(subscriptions)
          .values({
            organizationId: params.organizationId,
            customerId: customer.id,
            productId: item.product.id,
            planId: item.plan.id,
            initialSaleItemId: insertedItem!.id,
            status: data.saveAsDraft ? "draft" : "pending_payment",
            renewalMode: item.plan.defaultRenewalMode,
            currency: currencyMeta.code,
            priceMinor: item.lineTotalMinor,
            billingInterval: item.plan.billingInterval,
            intervalCount: item.plan.intervalCount,
            gracePeriodDays: item.plan.defaultGracePeriodDays,
            currentPeriodNumber: 0,
            fulfillmentStatus:
              item.product.fulfillmentMode === "none"
                ? "not_required"
                : "pending",
            upstreamActionRequired: isResellerUpstream,
            upstreamActionNote: isResellerUpstream
              ? `Manual upstream fulfillment required (${item.product.upstreamProviderName}).`
              : null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        createdSubscriptions.push(sub!);
      }
    }

    // Lock organization base_currency upon first posted (non-draft) financial transaction
    if (!data.saveAsDraft && !org.baseCurrencyLockedAt) {
      await tx
        .update(organization)
        .set({ baseCurrencyLockedAt: now, updatedAt: now })
        .where(eq(organization.id, org.id));
    }

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: data.saveAsDraft ? "sale.draft_created" : "sale.posted",
        entityType: "sale",
        entityId: createdSale!.id,
        correlationId: params.correlationId,
        metadata: {
          saleNumber: createdSale!.saleNumber,
          currency: createdSale!.currency,
          totalMinor: createdSale!.totalMinor.toString(),
          totalBaseMinor: createdSale!.totalBaseMinor.toString(),
          baseCurrencyLocked: !data.saveAsDraft,
          itemCount: createdItems.length,
        },
      },
      tx,
    );

    return {
      sale: createdSale!,
      items: createdItems,
      subscriptions: createdSubscriptions,
    };
  });
}

export const recordPaymentSchema = z.object({
  saleId: z.string().uuid("Select a valid sale."),
  financialAccountId: z.string().uuid().optional().or(z.literal("")),
  subscriptionId: z.string().uuid().optional().or(z.literal("")),
  renewalEventId: z.string().uuid().optional().or(z.literal("")),
  amountMajor: z.string().trim().min(1, "Payment amount is required."),
  currency: z.string().trim().min(3).max(3),
  settledSaleCurrencyMajor: z.string().trim().optional(),
  manualExchangeRate: z.string().trim().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentReference: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  idempotencyKey: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  paidAt: z.union([z.string().trim().min(1), z.date()]),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export async function recordPayment(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { payments: ["record"] });

  const parsed = recordPaymentSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid payment input.");
  }

  const data = parsed.data;
  const payCurrency = getCurrencyMetadata(data.currency).code;
  const paidAt = data.paidAt instanceof Date ? data.paidAt : new Date(data.paidAt);
  if (Number.isNaN(paidAt.getTime())) {
    throw new ValidationError("Provide a valid payment date.");
  }

  const amountMinor = parseMajorToMinorUnits(data.amountMajor, payCurrency);
  if (amountMinor <= 0n) {
    throw new ValidationError("Payment amount must be strictly greater than zero.");
  }

  try {
    return await withTransaction(async (tx) => {
      if (data.idempotencyKey) {
        const [dup] = await tx
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.organizationId, params.organizationId),
              eq(payments.idempotencyKey, data.idempotencyKey),
            ),
          )
          .limit(1);
        if (dup) {
          throw new ConflictError("Duplicate payment submission blocked by idempotency key.");
        }
      }

      const [org] = await tx
        .select()
        .from(organization)
        .where(eq(organization.id, params.organizationId))
        .limit(1);
      if (!org) throw new NotFoundError("Organization not found.");

      const [sale] = await tx
        .select()
        .from(sales)
        .where(
          and(
            eq(sales.organizationId, params.organizationId),
            eq(sales.id, data.saleId),
          ),
        )
        .for("update")
        .limit(1);
      if (!sale) {
        throw new NotFoundError("Sale not found in this organization.");
      }
      if (
        sale.status === "voided" ||
        sale.status === "draft" ||
        sale.status === "refunded"
      ) {
        throw new ConflictError(
          `Cannot record a payment against a '${sale.status}' sale.`,
        );
      }

      const settledSaleCurrencyMinor =
        payCurrency === sale.currency
          ? amountMinor
          : data.settledSaleCurrencyMajor?.trim()
            ? parseMajorToMinorUnits(data.settledSaleCurrencyMajor, sale.currency)
            : (() => {
                throw new ValidationError(
                  `Payment currency (${payCurrency}) differs from sale currency (${sale.currency}). Specify the settled amount credited in ${sale.currency}.`,
                );
              })();

      const remainingBefore = sale.totalMinor - sale.paidMinor;
      if (settledSaleCurrencyMinor > remainingBefore) {
        throw new ValidationError(
          `Payment exceeds remaining sale balance (${formatMoneyDisplay(remainingBefore, sale.currency)}).`,
        );
      }

      const fx = await resolveFxSnapshot(
        {
          organizationId: params.organizationId,
          txCurrency: payCurrency,
          baseCurrency: org.baseCurrency,
          manualRate: data.manualExchangeRate,
          asOf: paidAt,
        },
        tx,
      );
      const amountBaseMinor = fx.convert(amountMinor);
      const now = new Date();

      const [createdPayment] = await tx
        .insert(payments)
        .values({
          organizationId: params.organizationId,
          saleId: sale.id,
          customerId: sale.customerId,
          financialAccountId: data.financialAccountId || null,
          subscriptionId: data.subscriptionId || null,
          renewalEventId: data.renewalEventId || null,
          paymentReference: data.paymentReference,
          idempotencyKey: data.idempotencyKey,
          paymentMethod: data.paymentMethod,
          status: "recorded",
          currency: payCurrency,
          amountMinor,
          settledSaleCurrencyMinor,
          baseCurrencySnapshot: org.baseCurrency,
          exchangeRateToBase: fx.exchangeRateToBase,
          amountBaseMinor,
          refundedMinor: 0n,
          paidAt,
          notes: data.notes,
          recordedBy: params.actorUserId,
          createdAt: now,
        })
        .returning();

      const newPaidMinor = sale.paidMinor + settledSaleCurrencyMinor;
      const isFullyPaid = newPaidMinor >= sale.totalMinor;
      const nextSaleStatus: SaleStatus = isFullyPaid ? "paid" : "partially_paid";

      // Post customer payment inflow into the selected Cash/Bank/MFS account atomically
      if (data.financialAccountId) {
        await postAccountTransactionAtomic(
          {
            organizationId: params.organizationId,
            financialAccountId: data.financialAccountId,
            direction: "inflow",
            transactionType: "customer_payment",
            currency: payCurrency,
            amountMinor,
            referenceType: "payment",
            referenceId: createdPayment!.id,
            description: `Customer payment for sale ${sale.saleNumber}${data.paymentReference ? ` (Ref: ${data.paymentReference})` : ""}`,
            idempotencyKey: `customer_pay:${createdPayment!.id}`,
            occurredAt: paidAt,
            recordedBy: params.actorUserId,
          },
          tx,
        );
      }

      await tx
        .update(sales)
        .set({
          paidMinor: newPaidMinor,
          status: nextSaleStatus,
          postedAt: sale.postedAt ?? now,
          updatedAt: now,
        })
        .where(
          and(
            eq(sales.organizationId, params.organizationId),
            eq(sales.id, sale.id),
          ),
        );

      // Lock org base_currency on first posted financial transaction
      if (!org.baseCurrencyLockedAt) {
        await tx
          .update(organization)
          .set({ baseCurrencyLockedAt: now, updatedAt: now })
          .where(eq(organization.id, org.id));
      }

      // Activate/renew linked subscriptions when sale is fully paid
      if (isFullyPaid) {
        // Resolve renewal event linked directly to this renewal sale if caller didn't pass IDs explicitly
        const resolvedRenewalEvent = data.renewalEventId
          ? (
              await tx
                .select()
                .from(renewalEvents)
                .where(
                  and(
                    eq(renewalEvents.organizationId, params.organizationId),
                    eq(renewalEvents.id, data.renewalEventId),
                  ),
                )
                .limit(1)
            )[0] ?? null
          : sale.saleType === "renewal"
            ? (
                await tx
                  .select()
                  .from(renewalEvents)
                  .where(
                    and(
                      eq(renewalEvents.organizationId, params.organizationId),
                      eq(renewalEvents.renewalSaleId, sale.id),
                    ),
                  )
                  .limit(1)
              )[0] ?? null
            : null;

        const targetSubscriptionId =
          data.subscriptionId || resolvedRenewalEvent?.subscriptionId || null;
        const targetRenewalEventId =
          data.renewalEventId || resolvedRenewalEvent?.id || null;

        const linkedSubs = targetSubscriptionId
          ? await tx
              .select()
              .from(subscriptions)
              .where(
                and(
                  eq(subscriptions.organizationId, params.organizationId),
                  eq(subscriptions.id, targetSubscriptionId),
                ),
              )
          : await tx
              .select({ sub: subscriptions })
              .from(subscriptions)
              .innerJoin(
                saleItems,
                eq(subscriptions.initialSaleItemId, saleItems.id),
              )
              .where(
                and(
                  eq(subscriptions.organizationId, params.organizationId),
                  eq(saleItems.saleId, sale.id),
                ),
              )
              .then((rows) => rows.map((r) => r.sub));

        for (const sub of linkedSubs) {
          if (sub.status === "canceled") continue;

          // For onboarded historical opening balances, settling the remaining balance
          // activates a pending_payment subscription WITHOUT creating a duplicate period #2
          // or overwriting the onboarded historical start/renewal dates.
          if (sale.saleType === "historical_opening") {
            if (sub.status === "pending_payment") {
              await tx
                .update(subscriptions)
                .set({
                  status: "active",
                  updatedAt: now,
                })
                .where(
                  and(
                    eq(subscriptions.organizationId, params.organizationId),
                    eq(subscriptions.id, sub.id),
                  ),
                );
            }
            continue;
          }

          // For renewal sales, resolve the billed line item so replacement plans
          // update the subscription's active plan, price, currency, and billing cycle
          // while leaving all historical periods/sales strictly immutable.
          let renewalLineItem: typeof saleItems.$inferSelect | null = null;
          if (sale.saleType === "renewal") {
            const [itemRow] = await tx
              .select()
              .from(saleItems)
              .where(
                and(
                  eq(saleItems.organizationId, params.organizationId),
                  eq(saleItems.saleId, sale.id),
                ),
              )
              .limit(1);
            renewalLineItem = itemRow ?? null;
          }

          const effectiveProductId = renewalLineItem?.productId ?? sub.productId;
          const effectivePlanId = renewalLineItem?.planId ?? sub.planId;
          const effectivePriceMinor =
            renewalLineItem?.lineTotalMinor ?? sub.priceMinor;
          const effectiveCurrency = renewalLineItem?.currency ?? sub.currency;
          const effectiveInterval = (renewalLineItem?.billingIntervalSnapshot ??
            sub.billingInterval) as "day" | "week" | "month" | "year";
          const effectiveIntervalCount =
            renewalLineItem?.intervalCountSnapshot ?? sub.intervalCount;
          const planChanged =
            renewalLineItem !== null &&
            (effectivePlanId !== sub.planId ||
              effectiveProductId !== sub.productId ||
              effectiveInterval !== sub.billingInterval ||
              effectiveIntervalCount !== sub.intervalCount);

          const periodCalc = calculateNextSubscriptionPeriod({
            currentStatus: sub.status as typeof subscriptions.$inferSelect.status &
              ("draft" | "pending_payment" | "active" | "past_due" | "expired" | "paused" | "canceled"),
            currentPeriodEnd: sub.currentPeriodEnd,
            paidAt,
            interval: effectiveInterval,
            intervalCount: effectiveIntervalCount,
            gracePeriodDays: sub.gracePeriodDays,
            billingAnchorDay: planChanged ? null : sub.billingAnchorDay,
          });

          const nextPeriodNumber = sub.currentPeriodNumber + 1;

          // Close previous active period if one exists
          if (sub.currentPeriodNumber > 0) {
            await tx
              .update(subscriptionPeriods)
              .set({ status: "completed" })
              .where(
                and(
                  eq(subscriptionPeriods.organizationId, params.organizationId),
                  eq(subscriptionPeriods.subscriptionId, sub.id),
                  eq(subscriptionPeriods.periodNumber, sub.currentPeriodNumber),
                  eq(subscriptionPeriods.status, "active"),
                ),
              );
          }

          const priceBaseMinor =
            effectiveCurrency === org.baseCurrency
              ? effectivePriceMinor
              : convertMinorUnitsWithQuote({
                  amountMinor: effectivePriceMinor,
                  fromCurrency: effectiveCurrency,
                  toCurrency: org.baseCurrency,
                  quote: {
                    baseCurrency: sale.currency,
                    quoteCurrency: org.baseCurrency,
                    rate: sale.exchangeRateToBase,
                  },
                });

          await tx.insert(subscriptionPeriods).values({
            organizationId: params.organizationId,
            subscriptionId: sub.id,
            saleId: sale.id,
            paymentId: createdPayment!.id,
            periodNumber: nextPeriodNumber,
            startsAt: periodCalc.startsAt,
            endsAt: periodCalc.endsAt,
            status: "active",
            currency: effectiveCurrency,
            priceMinor: effectivePriceMinor,
            baseCurrencySnapshot: org.baseCurrency,
            exchangeRateToBase: sale.exchangeRateToBase,
            priceBaseMinor,
            createdAt: now,
          });

          await tx
            .update(subscriptions)
            .set({
              status: "active",
              pausedAt: null,
              productId: effectiveProductId,
              planId: effectivePlanId,
              priceMinor: effectivePriceMinor,
              currency: effectiveCurrency,
              billingInterval: effectiveInterval,
              intervalCount: effectiveIntervalCount,
              currentPeriodNumber: nextPeriodNumber,
              currentPeriodStart: periodCalc.startsAt,
              currentPeriodEnd: periodCalc.endsAt,
              graceEndsAt: periodCalc.graceEndsAt,
              billingAnchorDay: periodCalc.anchorDay,
              updatedAt: now,
            })
            .where(
              and(
                eq(subscriptions.organizationId, params.organizationId),
                eq(subscriptions.id, sub.id),
              ),
            );

          if (targetRenewalEventId) {
            await tx
              .update(renewalEvents)
              .set({
                status: "completed",
                renewalSaleId: sale.id,
                completedAt: now,
              })
              .where(
                and(
                  eq(renewalEvents.organizationId, params.organizationId),
                  eq(renewalEvents.id, targetRenewalEventId),
                ),
              );
          }

          if (nextPeriodNumber > 1 || targetRenewalEventId) {
            const [prod] = await tx
              .select({ name: products.name })
              .from(products)
              .where(eq(products.id, effectiveProductId))
              .limit(1);
            const [pln] = await tx
              .select({ name: plans.name })
              .from(plans)
              .where(eq(plans.id, effectivePlanId))
              .limit(1);

            await enqueueDomainEventNotifications(
              {
                organizationId: params.organizationId,
                organizationName: org.name,
                customerId: sub.customerId,
                subscriptionId: sub.id,
                eventType: "renewal_confirmed",
                bucketKey: `${sub.id}:p${nextPeriodNumber}`,
                variables: {
                  productName: prod?.name ?? "Subscription",
                  planName: pln?.name ?? "Plan",
                  newPeriodStart: periodCalc.startsAt.toISOString().slice(0, 10),
                  newPeriodEnd: periodCalc.endsAt.toISOString().slice(0, 10),
                  amountPaid: formatMoneyDisplay(amountMinor, payCurrency),
                },
              },
              tx,
            );
          }
        }
      }

      const remainingAfter = sale.totalMinor - newPaidMinor;
      await enqueueDomainEventNotifications(
        {
          organizationId: params.organizationId,
          organizationName: org.name,
          customerId: sale.customerId,
          subscriptionId: data.subscriptionId || null,
          eventType: "payment_received",
          bucketKey: createdPayment!.id,
          variables: {
            amountPaid: formatMoneyDisplay(amountMinor, payCurrency),
            paymentRef: createdPayment!.paymentReference ?? createdPayment!.id.slice(0, 8),
            saleRef: sale.saleNumber,
            remainingBalance: formatMoneyDisplay(
              remainingAfter > 0n ? remainingAfter : 0n,
              sale.currency,
            ),
          },
        },
        tx,
      );

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "payment.recorded",
          entityType: "payment",
          entityId: createdPayment!.id,
          correlationId: params.correlationId,
          metadata: {
            saleNumber: sale.saleNumber,
            method: createdPayment!.paymentMethod,
            currency: createdPayment!.currency,
            amountMinor: createdPayment!.amountMinor.toString(),
            saleStatusAfter: nextSaleStatus,
          },
        },
        tx,
      );

      return { payment: createdPayment!, saleStatus: nextSaleStatus };
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (
      msg.includes("payments_org_ref_uq") ||
      msg.includes("payments_org_idem_uq")
    ) {
      throw new ConflictError(
        "Duplicate payment blocked: this payment reference or idempotency key has already been recorded.",
      );
    }
    throw error;
  }
}

export const recordRefundSchema = z.object({
  paymentId: z.string().uuid("Select a valid payment."),
  financialAccountId: z.string().uuid().optional().or(z.literal("")),
  amountMajor: z.string().trim().min(1, "Refund amount is required."),
  manualExchangeRate: z.string().trim().optional(),
  reason: z.string().trim().min(3, "Refund reason is required.").max(500),
  refundReference: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  idempotencyKey: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  refundedAt: z.union([z.string().trim().min(1), z.date()]),
  cancelSubscriptionId: z.string().uuid().optional().or(z.literal("")),
});

export async function recordRefund(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(
    params.actorRole,
    { payments: ["refund"] },
    "Only owners, admins, and managers may issue refunds.",
  );

  const parsed = recordRefundSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid refund input.");
  }

  const data = parsed.data;
  const refundedAt =
    data.refundedAt instanceof Date ? data.refundedAt : new Date(data.refundedAt);
  if (Number.isNaN(refundedAt.getTime())) {
    throw new ValidationError("Provide a valid refund date.");
  }

  try {
    return await withTransaction(async (tx) => {
      if (data.idempotencyKey) {
        const [dup] = await tx
          .select({ id: refunds.id })
          .from(refunds)
          .where(
            and(
              eq(refunds.organizationId, params.organizationId),
              eq(refunds.idempotencyKey, data.idempotencyKey),
            ),
          )
          .limit(1);
        if (dup) {
          throw new ConflictError("Duplicate refund blocked by idempotency key.");
        }
      }

      const [org] = await tx
        .select()
        .from(organization)
        .where(eq(organization.id, params.organizationId))
        .limit(1);
      if (!org) throw new NotFoundError("Organization not found.");

      const [payment] = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.organizationId, params.organizationId),
            eq(payments.id, data.paymentId),
          ),
        )
        .for("update")
        .limit(1);
      if (!payment) {
        throw new NotFoundError("Original payment not found in this organization.");
      }

      const refundMinor = parseMajorToMinorUnits(
        data.amountMajor,
        payment.currency,
      );
      if (refundMinor <= 0n) {
        throw new ValidationError("Refund amount must be strictly greater than zero.");
      }

      const maxRefundable = payment.amountMinor - payment.refundedMinor;
      if (refundMinor > maxRefundable) {
        throw new ValidationError(
          `Refund exceeds remaining refundable amount (${formatMoneyDisplay(maxRefundable, payment.currency)}).`,
        );
      }

      const fx = await resolveFxSnapshot(
        {
          organizationId: params.organizationId,
          txCurrency: payment.currency,
          baseCurrency: org.baseCurrency,
          manualRate: data.manualExchangeRate,
          asOf: refundedAt,
        },
        tx,
      );
      const amountBaseMinor = fx.convert(refundMinor);
      const now = new Date();

      const [createdRefund] = await tx
        .insert(refunds)
        .values({
          organizationId: params.organizationId,
          paymentId: payment.id,
          saleId: payment.saleId,
          financialAccountId: data.financialAccountId || null,
          refundReference: data.refundReference,
          idempotencyKey: data.idempotencyKey,
          status: "recorded",
          currency: payment.currency,
          amountMinor: refundMinor,
          baseCurrencySnapshot: org.baseCurrency,
          exchangeRateToBase: fx.exchangeRateToBase,
          amountBaseMinor,
          reason: data.reason,
          refundedAt,
          recordedBy: params.actorUserId,
          createdAt: now,
        })
        .returning();

      const nextPaymentRefunded = payment.refundedMinor + refundMinor;
      const nextPaymentStatus: PaymentStatus =
        nextPaymentRefunded >= payment.amountMinor
          ? "refunded"
          : "partially_refunded";

      // Post refund outflow to the selected Cash/Bank/MFS account atomically
      if (data.financialAccountId) {
        await postAccountTransactionAtomic(
          {
            organizationId: params.organizationId,
            financialAccountId: data.financialAccountId,
            direction: "outflow",
            transactionType: "customer_refund",
            currency: payment.currency,
            amountMinor: refundMinor,
            referenceType: "refund",
            referenceId: createdRefund!.id,
            description: `Refund for payment ${payment.id.slice(0, 8)}: ${data.reason}`,
            idempotencyKey: `customer_refund:${createdRefund!.id}`,
            occurredAt: refundedAt,
            recordedBy: params.actorUserId,
          },
          tx,
        );
      }

      await tx
        .update(payments)
        .set({
          refundedMinor: nextPaymentRefunded,
          status: nextPaymentStatus,
        })
        .where(
          and(
            eq(payments.organizationId, params.organizationId),
            eq(payments.id, payment.id),
          ),
        );

      const [sale] = await tx
        .select()
        .from(sales)
        .where(
          and(
            eq(sales.organizationId, params.organizationId),
            eq(sales.id, payment.saleId),
          ),
        )
        .for("update")
        .limit(1);

      if (sale) {
        const nextSaleRefunded = sale.refundedMinor + refundMinor;
        const nextSaleStatus: SaleStatus =
          nextSaleRefunded >= sale.paidMinor
            ? "refunded"
            : "partially_refunded";
        await tx
          .update(sales)
          .set({
            refundedMinor: nextSaleRefunded,
            status: nextSaleStatus,
            updatedAt: now,
          })
          .where(
            and(
              eq(sales.organizationId, params.organizationId),
              eq(sales.id, sale.id),
            ),
          );
      }

      if (data.cancelSubscriptionId) {
        await tx
          .update(subscriptions)
          .set({
            status: "canceled",
            canceledAt: now,
            cancelReason: `Refund issued: ${data.reason}`,
            updatedAt: now,
          })
          .where(
            and(
              eq(subscriptions.organizationId, params.organizationId),
              eq(subscriptions.id, data.cancelSubscriptionId),
            ),
          );
      }

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "refund.recorded",
          entityType: "refund",
          entityId: createdRefund!.id,
          correlationId: params.correlationId,
          metadata: {
            paymentId: payment.id,
            currency: payment.currency,
            amountMinor: refundMinor.toString(),
            paymentStatusAfter: nextPaymentStatus,
            canceledSubscription: Boolean(data.cancelSubscriptionId),
          },
        },
        tx,
      );

      return createdRefund!;
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (
      msg.includes("refunds_org_ref_uq") ||
      msg.includes("refunds_org_idem_uq")
    ) {
      throw new ConflictError(
        "Duplicate refund blocked: this refund reference or idempotency key already exists.",
      );
    }
    throw error;
  }
}

export async function listSalesForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  status?: string;
  page?: number;
  pageSize?: number;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { sales: ["read"] });
  const executor = params.executor ?? getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [eq(sales.organizationId, params.organizationId)];
  if (params.status === "due") {
    conditions.push(inArray(sales.status, ["open", "partially_paid"]));
  } else if (params.status && params.status !== "all") {
    conditions.push(eq(sales.status, params.status));
  }

  const whereClause = and(...conditions);
  const [countRow] = await executor
    .select({ value: count() })
    .from(sales)
    .where(whereClause);

  const items = await executor
    .select({
      sale: sales,
      customerName: customers.displayName,
      customerCode: customers.customerCode,
    })
    .from(sales)
    .innerJoin(customers, eq(sales.customerId, customers.id))
    .where(whereClause)
    .orderBy(desc(sales.createdAt))
    .limit(pageSize)
    .offset(offset);

  return {
    items,
    total: Number(countRow?.value ?? 0),
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(Number(countRow?.value ?? 0) / pageSize)),
  };
}

export async function getSaleDetailForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  saleId: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { sales: ["read"] });
  const executor = params.executor ?? getDb();

  const [saleRow] = await executor
    .select({
      sale: sales,
      customer: customers,
    })
    .from(sales)
    .innerJoin(customers, eq(sales.customerId, customers.id))
    .where(
      and(eq(sales.organizationId, params.organizationId), eq(sales.id, params.saleId)),
    )
    .limit(1);

  if (!saleRow) {
    throw new NotFoundError("Sale not found in this organization.");
  }

  const [items, salePayments, saleRefunds, linkedRenewal] = await Promise.all([
    executor
      .select()
      .from(saleItems)
      .where(
        and(
          eq(saleItems.organizationId, params.organizationId),
          eq(saleItems.saleId, saleRow.sale.id),
        ),
      ),
    executor
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, params.organizationId),
          eq(payments.saleId, saleRow.sale.id),
        ),
      )
      .orderBy(desc(payments.paidAt)),
    executor
      .select()
      .from(refunds)
      .where(
        and(
          eq(refunds.organizationId, params.organizationId),
          eq(refunds.saleId, saleRow.sale.id),
        ),
      )
      .orderBy(desc(refunds.refundedAt)),
    executor
      .select({ subscriptionId: renewalEvents.subscriptionId })
      .from(renewalEvents)
      .where(
        and(
          eq(renewalEvents.organizationId, params.organizationId),
          eq(renewalEvents.renewalSaleId, saleRow.sale.id),
        ),
      )
      .limit(1),
  ]);

  let linkedSubscriptionId: string | null = linkedRenewal[0]?.subscriptionId ?? null;
  if (!linkedSubscriptionId && items[0]) {
    const [initSub] = await executor
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          eq(subscriptions.initialSaleItemId, items[0].id),
        ),
      )
      .limit(1);
    linkedSubscriptionId = initSub?.id ?? null;
  }

  return {
    sale: saleRow.sale,
    customer: saleRow.customer,
    items,
    payments: salePayments,
    refunds: saleRefunds,
    linkedSubscriptionId,
  };
}

export async function listPaymentsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { payments: ["read"] });
  const executor = params.executor ?? getDb();

  return executor
    .select({
      payment: payments,
      customerName: customers.displayName,
      saleNumber: sales.saleNumber,
    })
    .from(payments)
    .innerJoin(customers, eq(payments.customerId, customers.id))
    .innerJoin(sales, eq(payments.saleId, sales.id))
    .where(eq(payments.organizationId, params.organizationId))
    .orderBy(desc(payments.paidAt));
}

export async function listRefundsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { payments: ["read"] });
  const executor = params.executor ?? getDb();

  return executor
    .select({
      refund: refunds,
      saleNumber: sales.saleNumber,
      customerName: customers.displayName,
      paymentMethod: payments.paymentMethod,
      paymentReference: payments.paymentReference,
    })
    .from(refunds)
    .innerJoin(payments, eq(refunds.paymentId, payments.id))
    .innerJoin(sales, eq(refunds.saleId, sales.id))
    .innerJoin(customers, eq(sales.customerId, customers.id))
    .where(eq(refunds.organizationId, params.organizationId))
    .orderBy(desc(refunds.refundedAt));
}
