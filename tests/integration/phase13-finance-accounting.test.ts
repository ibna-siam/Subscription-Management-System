import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountTransactions, financialAccounts, user } from "@/db/schema";
import { ForbiddenError } from "@/lib/errors";
import {
  createFinancialAccount,
  ensureDefaultExpenseCategories,
  getFinanceOverview,
  recordExpense,
  transferBetweenAccounts,
  voidExpense,
} from "@/modules/finance/service";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 13 Finance & Accounting Subledger Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("reconciles cash accounts, internal transfers (zero P&L effect), expenses, void reversal, RBAC, and tenant isolation", async () => {
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "p13_owner",
        name: "P13 Owner",
        email: "p13-owner@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "p13_other",
        name: "P13 Other",
        email: "p13-other@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "p13_owner",
      correlationId: "p13_org_a",
      input: {
        name: "P13 Finance Alpha",
        slug: "p13-finance-alpha",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });
    const orgB = await createOrganizationWithOwner({
      actorUserId: "p13_other",
      correlationId: "p13_org_b",
      input: {
        name: "P13 Finance Beta",
        slug: "p13-finance-beta",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    // 1. RBAC guard: staff cannot create financial accounts
    await expect(
      createFinancialAccount({
        organizationId: orgA.id,
        actorUserId: "p13_owner",
        actorRole: "staff",
        correlationId: "p13_rbac_deny",
        input: {
          name: "Unauthorized Cash",
          accountType: "cash",
          currency: "USD",
          openingBalanceMajor: "100.00",
        },
      }),
    ).rejects.toThrow(ForbiddenError);

    // 2. Create Cash & Bank accounts with opening balances
    const cashAcc = await createFinancialAccount({
      organizationId: orgA.id,
      actorUserId: "p13_owner",
      actorRole: "owner",
      correlationId: "p13_acc_cash",
      input: {
        name: "Main Cash",
        accountType: "cash",
        currency: "USD",
        openingBalanceMajor: "1000.00",
      },
    });
    const bankAcc = await createFinancialAccount({
      organizationId: orgA.id,
      actorUserId: "p13_owner",
      actorRole: "owner",
      correlationId: "p13_acc_bank",
      input: {
        name: "Business Bank",
        accountType: "bank",
        currency: "USD",
        openingBalanceMajor: "500.00",
      },
    });

    // 3. Internal transfer ($200 from Cash -> Bank) must cancel out to 0 in consolidated Cash Flow
    await transferBetweenAccounts({
      organizationId: orgA.id,
      actorUserId: "p13_owner",
      actorRole: "owner",
      correlationId: "p13_xfer",
      input: {
        fromAccountId: cashAcc.id,
        toAccountId: bankAcc.id,
        amountMajor: "200.00",
        description: "Cash deposit to bank",
        idempotencyKey: "p13_xfer_1",
      },
    });

    const cats = await ensureDefaultExpenseCategories(orgA.id, harness.db);
    expect(cats.length).toBeGreaterThanOrEqual(9);

    // 4. Record paid expense ($150 from Bank) + unpaid expense ($50)
    const paidExp = await recordExpense({
      organizationId: orgA.id,
      actorUserId: "p13_owner",
      actorRole: "owner",
      correlationId: "p13_exp_1",
      input: {
        categoryId: cats[0]!.id,
        financialAccountId: bankAcc.id,
        description: "Office Internet",
        currency: "USD",
        amountMajor: "150.00",
        paidMajor: "150.00",
        expenseDate: "2027-01-02",
      },
    });
    await recordExpense({
      organizationId: orgA.id,
      actorUserId: "p13_owner",
      actorRole: "owner",
      correlationId: "p13_exp_2",
      input: {
        categoryId: cats[0]!.id,
        description: "Pending Software Bill",
        currency: "USD",
        amountMajor: "50.00",
        paidMajor: "0.00",
        expenseDate: "2027-01-02",
      },
    });

    // Check overview reconciliation
    const ov1 = await getFinanceOverview({
      organizationId: orgA.id,
      actorRole: "owner",
      executor: harness.db,
    });
    const usd1 = ov1.byCurrency.find((c) => c.currency === "USD")!;
    expect(usd1.cashBalanceMinor).toBe(135000n); // 1000 + 500 - 150
    expect(usd1.operatingExpensesMinor).toBe(20000n); // 150 + 50
    expect(usd1.netInternalTransfersMinor).toBe(0n); // 200 in - 200 out = 0!
    expect(usd1.costDataComplete).toBe(false);

    // 5. Void paid expense -> reverses $150 back to Bank account
    await voidExpense({
      organizationId: orgA.id,
      actorUserId: "p13_owner",
      actorRole: "owner",
      correlationId: "p13_void_1",
      expenseId: paidExp.id,
      reason: "Duplicate invoice",
    });

    const [bankAfterVoid] = await harness.db
      .select()
      .from(financialAccounts)
      .where(eq(financialAccounts.id, bankAcc.id));
    expect(bankAfterVoid!.currentBalanceMinor).toBe(70000n); // 500 + 200 - 150 + 150

    // 6. Verify append-only transaction history exists & matches tenant isolation
    const txsA = await harness.db
      .select()
      .from(accountTransactions)
      .where(eq(accountTransactions.organizationId, orgA.id));
    expect(txsA.length).toBe(6); // 2 opening + 2 transfer + 1 expense + 1 void reversal

    const ovB = await getFinanceOverview({
      organizationId: orgB.id,
      actorRole: "owner",
      executor: harness.db,
    });
    expect(ovB.accounts.length).toBe(0);
    expect(ovB.byCurrency.length).toBe(0);
  });
});
