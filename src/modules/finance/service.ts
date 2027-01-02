import crypto from "node:crypto";
import { and, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  ACCOUNT_TX_DIRECTIONS,
  FINANCIAL_ACCOUNT_TYPES,
  PAYMENT_METHODS,
  type OrganizationRole,
  accountTransactions,
  expenseCategories,
  expenses,
  financialAccounts,
  organization,
  payments,
  purchaseOrders,
  refunds,
  sales,
  supplierPayments,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import {
  convertMinorUnitsWithQuote,
  getCurrencyMetadata,
  parseExchangeRate,
  parseMajorToMinorUnits,
} from "@/modules/currency";
import { findLatestEffectiveRate } from "@/modules/exchange-rates/repository";
import { assertRolePermission } from "@/modules/rbac/permissions";

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Salaries & Staff Costs", slug: "salaries-staff" },
  { name: "Office & Operational Costs", slug: "office-operational" },
  { name: "Internet & Utilities", slug: "internet-utilities" },
  { name: "Software & Subscriptions", slug: "software-subscriptions" },
  { name: "Marketing & Advertising", slug: "marketing-advertising" },
  { name: "Rent", slug: "rent" },
  { name: "Transportation", slug: "transportation" },
  { name: "Maintenance", slug: "maintenance" },
  { name: "Other Expenses", slug: "other-expenses" },
] as const;

export async function ensureDefaultExpenseCategories(
  organizationId: string,
  executor: DbExecutor = getDb(),
) {
  await executor
    .insert(expenseCategories)
    .values(
      DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
        organizationId,
        name: c.name,
        slug: c.slug,
        isSystem: true,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  return executor
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.organizationId, organizationId))
    .orderBy(expenseCategories.name);
}

const createAccountSchema = z.object({
  name: z.string().trim().min(2).max(80),
  accountType: z.enum(FINANCIAL_ACCOUNT_TYPES),
  institutionName: z.string().trim().max(100).optional().nullable(),
  accountNumberMasked: z.string().trim().max(40).optional().nullable(),
  currency: z.string().trim().length(3),
  openingBalanceMajor: z.string().trim().optional().default("0"),
  isDefault: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function createFinancialAccount(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof createAccountSchema>;
}) {
  assertRolePermission(params.actorRole, { finance: ["manage_accounts"] });
  const parsed = createAccountSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid account input.");
  }

  const currency = getCurrencyMetadata(parsed.data.currency).code;
  const openingMinor = parseMajorToMinorUnits(
    parsed.data.openingBalanceMajor || "0",
    currency,
  );
  if (openingMinor < 0n) {
    throw new ValidationError("Opening balance cannot be negative.");
  }

  return withTransaction(async (tx) => {
    const now = new Date();
    const [created] = await tx
      .insert(financialAccounts)
      .values({
        organizationId: params.organizationId,
        name: parsed.data.name,
        accountType: parsed.data.accountType,
        institutionName: parsed.data.institutionName || null,
        accountNumberMasked: parsed.data.accountNumberMasked || null,
        currency,
        openingBalanceMinor: openingMinor,
        currentBalanceMinor: openingMinor,
        isDefault: parsed.data.isDefault,
        status: "active",
        notes: parsed.data.notes || null,
        createdBy: params.actorUserId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (openingMinor > 0n) {
      await tx.insert(accountTransactions).values({
        organizationId: params.organizationId,
        financialAccountId: created!.id,
        direction: "inflow",
        transactionType: "opening_balance",
        currency,
        amountMinor: openingMinor,
        balanceAfterMinor: openingMinor,
        referenceType: "financial_account",
        referenceId: created!.id,
        description: `Opening balance for ${created!.name}`,
        idempotencyKey: `opening:${created!.id}`,
        occurredAt: now,
        recordedBy: params.actorUserId,
      });
    }

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "finance.account_created",
        entityType: "financial_account",
        entityId: created!.id,
        correlationId: params.correlationId,
        metadata: {
          name: created!.name,
          accountType: created!.accountType,
          currency,
        },
      },
      tx,
    );

    return created!;
  });
}

const transferSchema = z.object({
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid(),
  amountMajor: z.string().trim().min(1),
  description: z.string().trim().min(2).max(200),
  occurredAt: z.string().trim().optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

/**
 * Atomic internal account transfer.
 * Writes paired `transfer_out` + `transfer_in` rows sharing `transferGroupId`
 * so consolidated Cash Flow and P&L NEVER count transfers as income or expense.
 */
export async function transferBetweenAccounts(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof transferSchema>;
}) {
  assertRolePermission(params.actorRole, { finance: ["transfer"] });
  const parsed = transferSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid transfer input.");
  }
  if (parsed.data.fromAccountId === parsed.data.toAccountId) {
    throw new ValidationError("Source and destination accounts must be different.");
  }

  return withTransaction(async (tx) => {
    if (parsed.data.idempotencyKey) {
      const [dup] = await tx
        .select({ id: accountTransactions.id })
        .from(accountTransactions)
        .where(
          and(
            eq(accountTransactions.organizationId, params.organizationId),
            eq(accountTransactions.idempotencyKey, `${parsed.data.idempotencyKey}:out`),
          ),
        )
        .limit(1);
      if (dup) {
        throw new ConflictError("Duplicate transfer blocked by idempotency key.");
      }
    }

    // Lock both accounts in deterministic sorted ID order to avoid deadlocks
    const sortedIds = [parsed.data.fromAccountId, parsed.data.toAccountId].sort();
    const locked = await tx
      .select()
      .from(financialAccounts)
      .where(
        and(
          eq(financialAccounts.organizationId, params.organizationId),
          inArray(financialAccounts.id, sortedIds),
        ),
      )
      .for("update");

    const fromAcc = locked.find((a) => a.id === parsed.data.fromAccountId);
    const toAcc = locked.find((a) => a.id === parsed.data.toAccountId);
    if (!fromAcc || !toAcc) {
      throw new NotFoundError("One or both financial accounts were not found.");
    }
    if (fromAcc.status !== "active" || toAcc.status !== "active") {
      throw new ConflictError("Cannot transfer using an archived account.");
    }
    if (fromAcc.currency !== toAcc.currency) {
      throw new ValidationError(
        `Cross-currency internal transfers (${fromAcc.currency} -> ${toAcc.currency}) are not yet supported. Transfer between same-currency accounts.`,
      );
    }

    const amountMinor = parseMajorToMinorUnits(parsed.data.amountMajor, fromAcc.currency);
    if (amountMinor <= 0n) {
      throw new ValidationError("Transfer amount must be greater than zero.");
    }
    if (fromAcc.currentBalanceMinor < amountMinor) {
      throw new ValidationError(
        `Insufficient funds in '${fromAcc.name}'.`,
      );
    }

    const now = new Date();
    const occurredAt = parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : now;
    const transferGroupId = crypto.randomUUID();

    const fromNext = fromAcc.currentBalanceMinor - amountMinor;
    const toNext = toAcc.currentBalanceMinor + amountMinor;

    await tx
      .update(financialAccounts)
      .set({ currentBalanceMinor: fromNext, updatedAt: now })
      .where(eq(financialAccounts.id, fromAcc.id));
    await tx
      .update(financialAccounts)
      .set({ currentBalanceMinor: toNext, updatedAt: now })
      .where(eq(financialAccounts.id, toAcc.id));

    await tx.insert(accountTransactions).values([
      {
        organizationId: params.organizationId,
        financialAccountId: fromAcc.id,
        direction: "outflow",
        transactionType: "transfer_out",
        currency: fromAcc.currency,
        amountMinor,
        balanceAfterMinor: fromNext,
        transferGroupId,
        referenceType: "account_transfer",
        referenceId: transferGroupId,
        description: `Transfer to ${toAcc.name}: ${parsed.data.description}`,
        idempotencyKey: parsed.data.idempotencyKey ? `${parsed.data.idempotencyKey}:out` : null,
        occurredAt,
        recordedBy: params.actorUserId,
      },
      {
        organizationId: params.organizationId,
        financialAccountId: toAcc.id,
        direction: "inflow",
        transactionType: "transfer_in",
        currency: toAcc.currency,
        amountMinor,
        balanceAfterMinor: toNext,
        transferGroupId,
        referenceType: "account_transfer",
        referenceId: transferGroupId,
        description: `Transfer from ${fromAcc.name}: ${parsed.data.description}`,
        idempotencyKey: parsed.data.idempotencyKey ? `${parsed.data.idempotencyKey}:in` : null,
        occurredAt,
        recordedBy: params.actorUserId,
      },
    ]);

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "finance.account_transfer",
        entityType: "financial_account",
        entityId: transferGroupId,
        correlationId: params.correlationId,
        metadata: {
          fromAccount: fromAcc.name,
          toAccount: toAcc.name,
          currency: fromAcc.currency,
        },
      },
      tx,
    );

    return { transferGroupId, fromBalanceAfter: fromNext, toBalanceAfter: toNext };
  });
}

const adjustSchema = z.object({
  accountId: z.string().uuid(),
  direction: z.enum(ACCOUNT_TX_DIRECTIONS),
  amountMajor: z.string().trim().min(1),
  reason: z.string().trim().min(3).max(300),
});

export async function adjustAccountBalance(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof adjustSchema>;
}) {
  assertRolePermission(params.actorRole, { finance: ["manage_accounts"] });
  const parsed = adjustSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid adjustment.");
  }

  return withTransaction(async (tx) => {
    const [acc] = await tx
      .select()
      .from(financialAccounts)
      .where(
        and(
          eq(financialAccounts.organizationId, params.organizationId),
          eq(financialAccounts.id, parsed.data.accountId),
        ),
      )
      .for("update")
      .limit(1);
    if (!acc) throw new NotFoundError("Financial account not found.");
    if (acc.status !== "active") {
      throw new ConflictError("Cannot adjust an archived account.");
    }

    const amountMinor = parseMajorToMinorUnits(parsed.data.amountMajor, acc.currency);
    if (amountMinor <= 0n) {
      throw new ValidationError("Adjustment amount must be greater than zero.");
    }

    const nextBalance =
      parsed.data.direction === "inflow"
        ? acc.currentBalanceMinor + amountMinor
        : acc.currentBalanceMinor - amountMinor;

    if (nextBalance < 0n) {
      throw new ValidationError("Adjustment would make account balance negative.");
    }

    const now = new Date();
    await tx
      .update(financialAccounts)
      .set({ currentBalanceMinor: nextBalance, updatedAt: now })
      .where(eq(financialAccounts.id, acc.id));

    await tx.insert(accountTransactions).values({
      organizationId: params.organizationId,
      financialAccountId: acc.id,
      direction: parsed.data.direction,
      transactionType: "adjustment",
      currency: acc.currency,
      amountMinor,
      balanceAfterMinor: nextBalance,
      referenceType: "manual_adjustment",
      referenceId: acc.id,
      description: `Adjustment: ${parsed.data.reason}`,
      occurredAt: now,
      recordedBy: params.actorUserId,
    });

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "finance.account_adjusted",
        entityType: "financial_account",
        entityId: acc.id,
        correlationId: params.correlationId,
        metadata: { direction: parsed.data.direction, reason: parsed.data.reason },
      },
      tx,
    );

    return { balanceAfterMinor: nextBalance };
  });
}

const recordExpenseSchema = z.object({
  categoryId: z.string().uuid(),
  supplierId: z.string().uuid().optional().nullable(),
  financialAccountId: z.string().uuid().optional().nullable(),
  description: z.string().trim().min(2).max(240),
  currency: z.string().trim().length(3),
  amountMajor: z.string().trim().min(1),
  paidMajor: z.string().trim().optional().default("0"),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().nullable(),
  expenseDate: z.string().trim().min(1),
  referenceCode: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function recordExpense(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof recordExpenseSchema>;
}) {
  assertRolePermission(params.actorRole, { finance: ["record_expense"] });
  const parsed = recordExpenseSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid expense input.");
  }

  return withTransaction(async (tx) => {
    const [org] = await tx
      .select()
      .from(organization)
      .where(eq(organization.id, params.organizationId))
      .limit(1);
    if (!org) throw new NotFoundError("Organization not found.");

    const [cat] = await tx
      .select()
      .from(expenseCategories)
      .where(
        and(
          eq(expenseCategories.organizationId, params.organizationId),
          eq(expenseCategories.id, parsed.data.categoryId),
        ),
      )
      .limit(1);
    if (!cat) throw new NotFoundError("Expense category not found.");

    const currency = getCurrencyMetadata(parsed.data.currency).code;
    const baseCurrency = getCurrencyMetadata(org.baseCurrency).code;
    const amountMinor = parseMajorToMinorUnits(parsed.data.amountMajor, currency);
    const paidMinor = parseMajorToMinorUnits(parsed.data.paidMajor || "0", currency);

    if (amountMinor <= 0n) {
      throw new ValidationError("Expense amount must be greater than zero.");
    }
    if (paidMinor < 0n || paidMinor > amountMinor) {
      throw new ValidationError("Paid amount must be between 0 and the expense total.");
    }

    const expenseDate = new Date(parsed.data.expenseDate);
    if (Number.isNaN(expenseDate.getTime())) {
      throw new ValidationError("Provide a valid expense date.");
    }

    let exchangeRateToBase = "1.00000000";
    let amountBaseMinor = amountMinor;
    if (currency !== baseCurrency) {
      const direct = await findLatestEffectiveRate(
        {
          organizationId: params.organizationId,
          baseCurrency: currency,
          quoteCurrency: baseCurrency,
          asOf: expenseDate,
        },
        tx,
      );
      if (direct) {
        exchangeRateToBase = direct.rate;
        amountBaseMinor = convertMinorUnitsWithQuote({
          amountMinor,
          fromCurrency: currency,
          toCurrency: baseCurrency,
          quote: {
            baseCurrency: direct.baseCurrency,
            quoteCurrency: direct.quoteCurrency,
            rate: direct.rate,
          },
        });
      } else {
        const inverse = await findLatestEffectiveRate(
          {
            organizationId: params.organizationId,
            baseCurrency,
            quoteCurrency: currency,
            asOf: expenseDate,
          },
          tx,
        );
        if (!inverse) {
          throw new ValidationError(
            `No exchange rate found between ${currency} and ${baseCurrency}.`,
          );
        }
        const parsedInv = parseExchangeRate(inverse.rate);
        const scale = 100_000_000n;
        const invScaled = (scale * scale + parsedInv.scaledRate / 2n) / parsedInv.scaledRate;
        exchangeRateToBase = `${invScaled / scale}.${(invScaled % scale).toString().padStart(8, "0")}`;
        amountBaseMinor = convertMinorUnitsWithQuote({
          amountMinor,
          fromCurrency: currency,
          toCurrency: baseCurrency,
          quote: {
            baseCurrency: inverse.baseCurrency,
            quoteCurrency: inverse.quoteCurrency,
            rate: inverse.rate,
          },
        });
      }
    }

    const status =
      paidMinor >= amountMinor
        ? "paid"
        : paidMinor > 0n
          ? "partially_paid"
          : "unpaid";

    const now = new Date();
    const expenseNumber = `EXP-${expenseDate.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    if (paidMinor > 0n && parsed.data.financialAccountId) {
      const [acc] = await tx
        .select()
        .from(financialAccounts)
        .where(
          and(
            eq(financialAccounts.organizationId, params.organizationId),
            eq(financialAccounts.id, parsed.data.financialAccountId),
          ),
        )
        .for("update")
        .limit(1);
      if (!acc) throw new NotFoundError("Selected payment account not found.");
      if (acc.status !== "active") {
        throw new ConflictError("Cannot pay expense from an archived account.");
      }
      if (acc.currency !== currency) {
        throw new ValidationError(
          `Account currency (${acc.currency}) must match expense currency (${currency}).`,
        );
      }
      if (acc.currentBalanceMinor < paidMinor) {
        throw new ValidationError(`Insufficient balance in '${acc.name}'.`);
      }

      const nextBalance = acc.currentBalanceMinor - paidMinor;
      await tx
        .update(financialAccounts)
        .set({ currentBalanceMinor: nextBalance, updatedAt: now })
        .where(eq(financialAccounts.id, acc.id));

      const [created] = await tx
        .insert(expenses)
        .values({
          organizationId: params.organizationId,
          categoryId: cat.id,
          supplierId: parsed.data.supplierId || null,
          financialAccountId: acc.id,
          expenseNumber,
          description: parsed.data.description,
          status,
          paymentMethod: parsed.data.paymentMethod || null,
          currency,
          amountMinor,
          paidMinor,
          baseCurrencySnapshot: baseCurrency,
          exchangeRateToBase,
          amountBaseMinor,
          expenseDate,
          paidAt: now,
          referenceCode: parsed.data.referenceCode || null,
          notes: parsed.data.notes || null,
          recordedBy: params.actorUserId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(accountTransactions).values({
        organizationId: params.organizationId,
        financialAccountId: acc.id,
        direction: "outflow",
        transactionType: "expense_payment",
        currency,
        amountMinor: paidMinor,
        balanceAfterMinor: nextBalance,
        referenceType: "expense",
        referenceId: created!.id,
        description: `Expense ${expenseNumber}: ${parsed.data.description}`,
        idempotencyKey: `expense_pay:${created!.id}`,
        occurredAt: now,
        recordedBy: params.actorUserId,
      });

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "finance.expense_recorded",
          entityType: "expense",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: { expenseNumber, category: cat.name, status, currency },
        },
        tx,
      );

      return created!;
    }

    const [created] = await tx
      .insert(expenses)
      .values({
        organizationId: params.organizationId,
        categoryId: cat.id,
        supplierId: parsed.data.supplierId || null,
        financialAccountId: parsed.data.financialAccountId || null,
        expenseNumber,
        description: parsed.data.description,
        status,
        paymentMethod: parsed.data.paymentMethod || null,
        currency,
        amountMinor,
        paidMinor,
        baseCurrencySnapshot: baseCurrency,
        exchangeRateToBase,
        amountBaseMinor,
        expenseDate,
        paidAt: paidMinor > 0n ? now : null,
        referenceCode: parsed.data.referenceCode || null,
        notes: parsed.data.notes || null,
        recordedBy: params.actorUserId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "finance.expense_recorded",
        entityType: "expense",
        entityId: created!.id,
        correlationId: params.correlationId,
        metadata: { expenseNumber, category: cat.name, status, currency },
      },
      tx,
    );

    return created!;
  });
}

export async function voidExpense(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  expenseId: string;
  reason: string;
}) {
  assertRolePermission(params.actorRole, { finance: ["void"] });
  if (!params.reason.trim()) {
    throw new ValidationError("Provide a reason for voiding this expense.");
  }

  return withTransaction(async (tx) => {
    const [exp] = await tx
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.organizationId, params.organizationId),
          eq(expenses.id, params.expenseId),
        ),
      )
      .for("update")
      .limit(1);
    if (!exp) throw new NotFoundError("Expense not found.");
    if (exp.status === "voided") {
      throw new ConflictError("Expense is already voided.");
    }

    const now = new Date();
    await tx
      .update(expenses)
      .set({
        status: "voided",
        voidReason: params.reason.trim(),
        voidedAt: now,
        updatedAt: now,
      })
      .where(eq(expenses.id, exp.id));

    // Reversal entry if money had already been deducted from a financial account
    if (exp.paidMinor > 0n && exp.financialAccountId) {
      const [acc] = await tx
        .select()
        .from(financialAccounts)
        .where(
          and(
            eq(financialAccounts.organizationId, params.organizationId),
            eq(financialAccounts.id, exp.financialAccountId),
          ),
        )
        .for("update")
        .limit(1);
      if (acc) {
        const nextBalance = acc.currentBalanceMinor + exp.paidMinor;
        await tx
          .update(financialAccounts)
          .set({ currentBalanceMinor: nextBalance, updatedAt: now })
          .where(eq(financialAccounts.id, acc.id));

        await tx.insert(accountTransactions).values({
          organizationId: params.organizationId,
          financialAccountId: acc.id,
          direction: "inflow",
          transactionType: "adjustment",
          currency: exp.currency,
          amountMinor: exp.paidMinor,
          balanceAfterMinor: nextBalance,
          referenceType: "expense_void_reversal",
          referenceId: exp.id,
          description: `Reversal of voided expense ${exp.expenseNumber}: ${params.reason.trim()}`,
          idempotencyKey: `expense_void:${exp.id}`,
          occurredAt: now,
          recordedBy: params.actorUserId,
        });
      }
    }

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "finance.expense_voided",
        entityType: "expense",
        entityId: exp.id,
        correlationId: params.correlationId,
        metadata: { expenseNumber: exp.expenseNumber, reason: params.reason.trim() },
      },
      tx,
    );

    return { voidedId: exp.id };
  });
}

function addMap(map: Map<string, bigint>, currency: string, delta: bigint) {
  map.set(currency, (map.get(currency) ?? 0n) + delta);
}

export async function getFinanceOverview(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  fromDate?: Date;
  toDate?: Date;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { finance: ["read"] });
  const executor = params.executor ?? getDb();

  const salesConds = [
    eq(sales.organizationId, params.organizationId),
    ne(sales.status, "draft"),
    ne(sales.status, "voided"),
    ne(sales.saleType, "historical_opening"),
  ];
  const historicalSalesConds = [
    eq(sales.organizationId, params.organizationId),
    ne(sales.status, "draft"),
    ne(sales.status, "voided"),
    eq(sales.saleType, "historical_opening"),
  ];
  const payConds = [eq(payments.organizationId, params.organizationId)];
  const refConds = [
    eq(refunds.organizationId, params.organizationId),
    ne(refunds.status, "voided"),
  ];
  const expConds = [
    eq(expenses.organizationId, params.organizationId),
    ne(expenses.status, "voided"),
  ];
  const supPayConds = [eq(supplierPayments.organizationId, params.organizationId)];
  const txConds = [eq(accountTransactions.organizationId, params.organizationId)];

  if (params.fromDate) {
    salesConds.push(gte(sales.createdAt, params.fromDate));
    historicalSalesConds.push(gte(sales.createdAt, params.fromDate));
    payConds.push(gte(payments.paidAt, params.fromDate));
    refConds.push(gte(refunds.refundedAt, params.fromDate));
    expConds.push(gte(expenses.expenseDate, params.fromDate));
    supPayConds.push(gte(supplierPayments.paidAt, params.fromDate));
    txConds.push(gte(accountTransactions.occurredAt, params.fromDate));
  }
  if (params.toDate) {
    salesConds.push(lte(sales.createdAt, params.toDate));
    historicalSalesConds.push(lte(sales.createdAt, params.toDate));
    payConds.push(lte(payments.paidAt, params.toDate));
    refConds.push(lte(refunds.refundedAt, params.toDate));
    expConds.push(lte(expenses.expenseDate, params.toDate));
    supPayConds.push(lte(supplierPayments.paidAt, params.toDate));
    txConds.push(lte(accountTransactions.occurredAt, params.toDate));
  }

  const [
    accounts,
    categories,
    orgSales,
    historicalOrgSales,
    allOpenSales,
    orgPayments,
    orgRefunds,
    orgExpenses,
    orgPos,
    orgSupPayments,
    orgAccountTxs,
  ] = await Promise.all([
    executor
      .select()
      .from(financialAccounts)
      .where(eq(financialAccounts.organizationId, params.organizationId))
      .orderBy(financialAccounts.name),
    ensureDefaultExpenseCategories(params.organizationId, executor),
    executor
      .select({
        currency: sales.currency,
        totalMinor: sales.totalMinor,
      })
      .from(sales)
      .where(and(...salesConds)),
    executor
      .select({
        currency: sales.currency,
        totalMinor: sales.totalMinor,
      })
      .from(sales)
      .where(and(...historicalSalesConds)),
    executor
      .select({
        currency: sales.currency,
        remainingMinor: sql<string>`COALESCE(SUM(${sales.totalMinor} - ${sales.paidMinor}), 0)::text`,
      })
      .from(sales)
      .where(
        and(
          eq(sales.organizationId, params.organizationId),
          inArray(sales.status, ["open", "partially_paid"]),
          sql`${sales.totalMinor} > ${sales.paidMinor}`,
        ),
      )
      .groupBy(sales.currency),
    executor
      .select({
        currency: payments.currency,
        amountMinor: payments.amountMinor,
      })
      .from(payments)
      .where(and(...payConds)),
    executor
      .select({
        currency: refunds.currency,
        amountMinor: refunds.amountMinor,
      })
      .from(refunds)
      .where(and(...refConds)),
    executor
      .select({
        id: expenses.id,
        expenseNumber: expenses.expenseNumber,
        description: expenses.description,
        categoryId: expenses.categoryId,
        status: expenses.status,
        currency: expenses.currency,
        amountMinor: expenses.amountMinor,
        paidMinor: expenses.paidMinor,
        expenseDate: expenses.expenseDate,
      })
      .from(expenses)
      .where(and(...expConds))
      .orderBy(desc(expenses.expenseDate)),
    executor
      .select({
        currency: purchaseOrders.currency,
        remainingMinor: sql<string>`COALESCE(SUM(${purchaseOrders.totalMinor} - ${purchaseOrders.paidMinor}), 0)::text`,
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, params.organizationId),
          ne(purchaseOrders.status, "canceled"),
          sql`${purchaseOrders.totalMinor} > ${purchaseOrders.paidMinor}`,
        ),
      )
      .groupBy(purchaseOrders.currency),
    executor
      .select({
        currency: supplierPayments.currency,
        amountMinor: supplierPayments.amountMinor,
      })
      .from(supplierPayments)
      .where(and(...supPayConds)),
    executor
      .select({
        currency: accountTransactions.currency,
        direction: accountTransactions.direction,
        transactionType: accountTransactions.transactionType,
        amountMinor: accountTransactions.amountMinor,
      })
      .from(accountTransactions)
      .where(and(...txConds)),
  ]);

  const currencies = new Set<string>();
  const revenue = new Map<string, bigint>();
  const historicalRevenue = new Map<string, bigint>();
  const cashCollected = new Map<string, bigint>();
  const refundTotals = new Map<string, bigint>();
  const expenseTotals = new Map<string, bigint>();
  const receivables = new Map<string, bigint>();
  const payables = new Map<string, bigint>();
  const supplierPaid = new Map<string, bigint>();
  const cashBalances = new Map<string, bigint>();
  const cashTypeBalances = new Map<string, { cash: bigint; bank: bigint; mfs: bigint; other: bigint }>();
  const moneyInByAccount = new Map<string, bigint>();
  const moneyOutByAccount = new Map<string, bigint>();
  const operatingInflows = new Map<string, bigint>();
  const operatingOutflows = new Map<string, bigint>();
  const digitalAcquisitionOutflows = new Map<string, bigint>();
  const transferNet = new Map<string, bigint>();

  for (const a of accounts) {
    if (a.status === "active") {
      currencies.add(a.currency);
      addMap(cashBalances, a.currency, a.currentBalanceMinor);
      const bucket = cashTypeBalances.get(a.currency) ?? {
        cash: 0n,
        bank: 0n,
        mfs: 0n,
        other: 0n,
      };
      if (a.accountType === "cash") bucket.cash += a.currentBalanceMinor;
      else if (a.accountType === "bank") bucket.bank += a.currentBalanceMinor;
      else if (a.accountType === "mfs") bucket.mfs += a.currentBalanceMinor;
      else bucket.other += a.currentBalanceMinor;
      cashTypeBalances.set(a.currency, bucket);
    }
  }
  for (const s of orgSales) {
    currencies.add(s.currency);
    addMap(revenue, s.currency, s.totalMinor);
  }
  for (const hs of historicalOrgSales) {
    currencies.add(hs.currency);
    addMap(historicalRevenue, hs.currency, hs.totalMinor);
  }
  for (const r of allOpenSales) {
    currencies.add(r.currency);
    addMap(receivables, r.currency, BigInt(r.remainingMinor || "0"));
  }
  for (const p of orgPayments) {
    currencies.add(p.currency);
    addMap(cashCollected, p.currency, p.amountMinor);
  }
  for (const rf of orgRefunds) {
    currencies.add(rf.currency);
    addMap(refundTotals, rf.currency, rf.amountMinor);
  }
  for (const e of orgExpenses) {
    currencies.add(e.currency);
    addMap(expenseTotals, e.currency, e.amountMinor);
  }
  for (const po of orgPos) {
    currencies.add(po.currency);
    addMap(payables, po.currency, BigInt(po.remainingMinor || "0"));
  }
  for (const sp of orgSupPayments) {
    currencies.add(sp.currency);
    addMap(supplierPaid, sp.currency, sp.amountMinor);
  }
  for (const t of orgAccountTxs) {
    currencies.add(t.currency);
    if (t.transactionType === "transfer_in") {
      addMap(transferNet, t.currency, t.amountMinor);
    } else if (t.transactionType === "transfer_out") {
      addMap(transferNet, t.currency, -t.amountMinor);
    } else if (t.transactionType === "digital_account_acquisition") {
      addMap(digitalAcquisitionOutflows, t.currency, t.amountMinor);
    } else if (t.transactionType !== "opening_balance") {
      if (t.direction === "inflow") {
        addMap(operatingInflows, t.currency, t.amountMinor);
      } else {
        addMap(operatingOutflows, t.currency, t.amountMinor);
      }
    }
  }

  // Compute total money in/out per account from ALL account_transactions (excl. opening_balance)
  const accountTotals = await executor
    .select({
      financialAccountId: accountTransactions.financialAccountId,
      direction: accountTransactions.direction,
      transactionType: accountTransactions.transactionType,
      totalMinor: sql<string>`COALESCE(SUM(${accountTransactions.amountMinor}), 0)::text`,
    })
    .from(accountTransactions)
    .where(eq(accountTransactions.organizationId, params.organizationId))
    .groupBy(
      accountTransactions.financialAccountId,
      accountTransactions.direction,
      accountTransactions.transactionType,
    );

  for (const row of accountTotals) {
    if (row.transactionType === "opening_balance") continue;
    const amt = BigInt(row.totalMinor || "0");
    if (row.direction === "inflow") {
      moneyInByAccount.set(
        row.financialAccountId,
        (moneyInByAccount.get(row.financialAccountId) ?? 0n) + amt,
      );
    } else {
      moneyOutByAccount.set(
        row.financialAccountId,
        (moneyOutByAccount.get(row.financialAccountId) ?? 0n) + amt,
      );
    }
  }

  const byCurrency = Array.from(currencies)
    .sort()
    .map((currency) => {
      const rev = revenue.get(currency) ?? 0n;
      const ref = refundTotals.get(currency) ?? 0n;
      const netRevenue = rev - ref;
      const opExp = expenseTotals.get(currency) ?? 0n;
      const typeBucket = cashTypeBalances.get(currency) ?? {
        cash: 0n,
        bank: 0n,
        mfs: 0n,
        other: 0n,
      };
      return {
        currency,
        recognizedRevenueMinor: rev,
        historicalOpeningSalesMinor: historicalRevenue.get(currency) ?? 0n,
        refundsMinor: ref,
        netRevenueMinor: netRevenue,
        cashCollectedMinor: cashCollected.get(currency) ?? 0n,
        cashBalanceMinor: cashBalances.get(currency) ?? 0n,
        totalCashOnlyMinor: typeBucket.cash,
        totalBankOnlyMinor: typeBucket.bank,
        totalMfsOnlyMinor: typeBucket.mfs,
        totalOtherBalanceMinor: typeBucket.other,
        operatingExpensesMinor: opExp,
        digitalAccountAcquisitionMinor:
          digitalAcquisitionOutflows.get(currency) ?? 0n,
        /** Operating result BEFORE COGS — explicitly flagged incomplete when COGS is unbooked. */
        netBeforeCogsMinor: netRevenue - opExp,
        costDataComplete: false,
        accountsReceivableMinor: receivables.get(currency) ?? 0n,
        accountsPayableMinor: payables.get(currency) ?? 0n,
        supplierPaymentsMinor: supplierPaid.get(currency) ?? 0n,
        operatingInflowsMinor: operatingInflows.get(currency) ?? 0n,
        operatingOutflowsMinor: operatingOutflows.get(currency) ?? 0n,
        netInternalTransfersMinor: transferNet.get(currency) ?? 0n,
      };
    });

  return {
    accounts: accounts.map((a) => ({
      ...a,
      totalInMinor: moneyInByAccount.get(a.id) ?? 0n,
      totalOutMinor: moneyOutByAccount.get(a.id) ?? 0n,
    })),
    categories,
    recentExpenses: orgExpenses.slice(0, 25),
    byCurrency,
  };
}

/**
 * Complete transaction ledger for a single financial account with running balance
 * and optional date/type filtering. Enforces strict tenant isolation and RBAC.
 */
export async function getFinancialAccountLedger(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  accountId: string;
  fromDate?: Date;
  toDate?: Date;
  transactionType?: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { finance: ["read"] });
  const executor = params.executor ?? getDb();

  const [account] = await executor
    .select()
    .from(financialAccounts)
    .where(
      and(
        eq(financialAccounts.organizationId, params.organizationId),
        eq(financialAccounts.id, params.accountId),
      ),
    )
    .limit(1);

  if (!account) {
    throw new NotFoundError("Financial account not found in this organization.");
  }

  const conds = [
    eq(accountTransactions.organizationId, params.organizationId),
    eq(accountTransactions.financialAccountId, account.id),
  ];
  if (params.fromDate) conds.push(gte(accountTransactions.occurredAt, params.fromDate));
  if (params.toDate) conds.push(lte(accountTransactions.occurredAt, params.toDate));
  if (params.transactionType && params.transactionType !== "all") {
    conds.push(eq(accountTransactions.transactionType, params.transactionType));
  }

  const transactions = await executor
    .select()
    .from(accountTransactions)
    .where(and(...conds))
    .orderBy(desc(accountTransactions.occurredAt), desc(accountTransactions.createdAt))
    .limit(500);

  let totalInMinor = 0n;
  let totalOutMinor = 0n;
  for (const t of transactions) {
    if (t.transactionType === "opening_balance") continue;
    if (t.direction === "inflow") totalInMinor += t.amountMinor;
    else totalOutMinor += t.amountMinor;
  }

  return {
    account,
    transactions,
    filteredTotalInMinor: totalInMinor,
    filteredTotalOutMinor: totalOutMinor,
  };
}

/**
 * Read-only financial reconciliation report comparing each account's stored balance
 * against `SUM(inflows) - SUM(outflows)` from `account_transactions`.
 * NEVER silently mutates financial records.
 */
export async function getFinancialReconciliationReport(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { finance: ["read"] });
  const executor = params.executor ?? getDb();

  const [accounts, txs] = await Promise.all([
    executor
      .select()
      .from(financialAccounts)
      .where(eq(financialAccounts.organizationId, params.organizationId))
      .orderBy(financialAccounts.name),
    executor
      .select({
        financialAccountId: accountTransactions.financialAccountId,
        direction: accountTransactions.direction,
        transactionType: accountTransactions.transactionType,
        amountMinor: accountTransactions.amountMinor,
      })
      .from(accountTransactions)
      .where(eq(accountTransactions.organizationId, params.organizationId)),
  ]);

  const byAccount = new Map<
    string,
    { openingTx: bigint; inflows: bigint; outflows: bigint; count: number }
  >();
  for (const t of txs) {
    const entry = byAccount.get(t.financialAccountId) ?? {
      openingTx: 0n,
      inflows: 0n,
      outflows: 0n,
      count: 0,
    };
    entry.count += 1;
    if (t.transactionType === "opening_balance") {
      entry.openingTx += t.amountMinor;
    } else if (t.direction === "inflow") {
      entry.inflows += t.amountMinor;
    } else {
      entry.outflows += t.amountMinor;
    }
    byAccount.set(t.financialAccountId, entry);
  }

  const items = accounts.map((acc) => {
    const stats = byAccount.get(acc.id) ?? {
      openingTx: 0n,
      inflows: 0n,
      outflows: 0n,
      count: 0,
    };
    const expectedBalanceMinor =
      (stats.openingTx > 0n ? stats.openingTx : acc.openingBalanceMinor) +
      stats.inflows -
      stats.outflows;
    const differenceMinor = acc.currentBalanceMinor - expectedBalanceMinor;
    return {
      accountId: acc.id,
      accountName: acc.name,
      accountType: acc.accountType,
      currency: acc.currency,
      openingBalanceMinor: acc.openingBalanceMinor,
      totalInflowsMinor: stats.inflows,
      totalOutflowsMinor: stats.outflows,
      expectedBalanceMinor,
      displayedBalanceMinor: acc.currentBalanceMinor,
      differenceMinor,
      isReconciled: differenceMinor === 0n,
      transactionCount: stats.count,
    };
  });

  const mismatchCount = items.filter((i) => !i.isReconciled).length;
  return { items, mismatchCount, allReconciled: mismatchCount === 0 };
}
