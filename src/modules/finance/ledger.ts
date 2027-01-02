import { and, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import {
  type AccountTxDirection,
  type AccountTxType,
  accountTransactions,
  financialAccounts,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

/**
 * Single authoritative helper for posting money movement into a financial account
 * inside the caller's ACID transaction with row-level `FOR UPDATE` locking,
 * currency matching, non-negative balance protection, and idempotency.
 */
export async function postAccountTransactionAtomic(
  params: {
    organizationId: string;
    financialAccountId: string;
    direction: AccountTxDirection;
    transactionType: AccountTxType;
    currency: string;
    amountMinor: bigint;
    referenceType: string;
    referenceId: string;
    description: string;
    idempotencyKey: string;
    occurredAt: Date;
    recordedBy: string;
    allowNegativeBalance?: boolean;
  },
  tx: DbExecutor,
) {
  if (params.amountMinor <= 0n) {
    throw new ValidationError("Transaction amount must be greater than zero.");
  }

  const [dup] = await tx
    .select({ id: accountTransactions.id })
    .from(accountTransactions)
    .where(
      and(
        eq(accountTransactions.organizationId, params.organizationId),
        eq(accountTransactions.idempotencyKey, params.idempotencyKey),
      ),
    )
    .limit(1);
  if (dup) {
    throw new ConflictError(
      "Duplicate account ledger entry blocked by idempotency key.",
    );
  }

  const [account] = await tx
    .select()
    .from(financialAccounts)
    .where(
      and(
        eq(financialAccounts.organizationId, params.organizationId),
        eq(financialAccounts.id, params.financialAccountId),
      ),
    )
    .for("update")
    .limit(1);

  if (!account) {
    throw new NotFoundError(
      "Selected financial account was not found in this organization.",
    );
  }
  if (account.status !== "active") {
    throw new ConflictError(
      `Cannot post transaction to archived account '${account.name}'.`,
    );
  }
  if (account.currency !== params.currency) {
    throw new ValidationError(
      `Account currency (${account.currency}) must match transaction currency (${params.currency}).`,
    );
  }

  const nextBalance =
    params.direction === "inflow"
      ? account.currentBalanceMinor + params.amountMinor
      : account.currentBalanceMinor - params.amountMinor;

  if (!params.allowNegativeBalance && nextBalance < 0n) {
    throw new ValidationError(
      `Insufficient balance in '${account.name}'.`,
    );
  }

  await tx
    .update(financialAccounts)
    .set({
      currentBalanceMinor: nextBalance,
      updatedAt: new Date(),
    })
    .where(eq(financialAccounts.id, account.id));

  const [entry] = await tx
    .insert(accountTransactions)
    .values({
      organizationId: params.organizationId,
      financialAccountId: account.id,
      direction: params.direction,
      transactionType: params.transactionType,
      currency: params.currency,
      amountMinor: params.amountMinor,
      balanceAfterMinor: nextBalance,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      description: params.description,
      idempotencyKey: params.idempotencyKey,
      occurredAt: params.occurredAt,
      recordedBy: params.recordedBy,
    })
    .returning();

  return { entry: entry!, account, balanceAfterMinor: nextBalance };
}

/**
 * Lists active financial accounts safely (returns [] if migration 0005/0007 not applied yet).
 */
export async function listActiveFinancialAccountsSafe(
  organizationId: string,
  executor: DbExecutor,
) {
  try {
    return await executor
      .select({
        id: financialAccounts.id,
        name: financialAccounts.name,
        accountType: financialAccounts.accountType,
        currency: financialAccounts.currency,
        currentBalanceMinor: financialAccounts.currentBalanceMinor,
      })
      .from(financialAccounts)
      .where(
        and(
          eq(financialAccounts.organizationId, organizationId),
          eq(financialAccounts.status, "active"),
        ),
      )
      .orderBy(financialAccounts.name);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const causeMsg =
      error instanceof Error &&
      "cause" in error &&
      error.cause instanceof Error
        ? error.cause.message
        : "";
    if (
      msg.includes("42P01") ||
      causeMsg.includes("42P01") ||
      msg.includes("does not exist") ||
      causeMsg.includes("does not exist")
    ) {
      return [];
    }
    throw error;
  }
}
