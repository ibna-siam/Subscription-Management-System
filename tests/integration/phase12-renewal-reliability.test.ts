import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  notifications,
  notificationSettings,
  renewalEvents,
  sales,
  subscriptionPeriods,
  subscriptions,
  user,
} from "@/db/schema";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { createPlan, createProduct } from "@/modules/catalog/service";
import { createCustomer } from "@/modules/customers/service";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import { createSale, recordPayment } from "@/modules/sales/service";
import {
  cancelSubscription,
  createRenewalSaleForSubscription,
  initiateManualRenewal,
} from "@/modules/subscriptions/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 12 Subscription Renewal Reliability Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("supports early renewal, idempotent retries, expired/lapsed reactivation, partial+multiple payments, admin alerts, and tenant/cancel guards", async () => {
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "p12_owner_a",
        name: "P12 Owner A",
        email: "p12-a@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "p12_owner_b",
        name: "P12 Owner B",
        email: "p12-b@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "p12_owner_a",
      correlationId: "p12_org_a",
      input: {
        name: "P12 Alpha",
        slug: "p12-alpha",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });
    const orgB = await createOrganizationWithOwner({
      actorUserId: "p12_owner_b",
      correlationId: "p12_org_b",
      input: {
        name: "P12 Beta",
        slug: "p12-beta",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    await harness.db.insert(notificationSettings).values({
      organizationId: orgA.id,
      eventType: "renewal_confirmed",
      isEnabled: true,
      emailEnabled: true,
      telegramEnabled: false,
      staffAlertEmail: "ops-p12@alpha.test",
    });

    const cust = (
      await createCustomer({
        organizationId: orgA.id,
        actorUserId: "p12_owner_a",
        actorRole: "owner",
        correlationId: "p12_c1",
        input: {
          displayName: "Renewal Buyer",
          email: "buyer-private@example.com",
          emailOptIn: true,
          billingCurrency: "USD",
        },
      })
    ).customer;

    const prod = await createProduct({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_p1",
      input: {
        sku: "P12-CHATGPT",
        name: "ChatGPT Plus",
        productType: "ai_tool",
        fulfillmentMode: "seat_assignment",
      },
    });

    const plan = await createPlan({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_pl1",
      input: {
        productId: prod.id,
        name: "Monthly",
        billingInterval: "month",
        intervalCount: 1,
        currency: "USD",
        priceMajor: "100.00",
        defaultGracePeriodDays: 3,
      },
    });

    // Initial sale & full payment on 2027-01-01
    const initSale = (
      await createSale({
        organizationId: orgA.id,
        actorUserId: "p12_owner_a",
        actorRole: "owner",
        correlationId: "p12_s1",
        input: {
          customerId: cust.id,
          currency: "USD",
          items: [{ planId: plan.id, quantity: 1, createSubscription: true }],
        },
      })
    ).sale;

    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_pay1",
      input: {
        saleId: initSale.id,
        amountMajor: "100.00",
        currency: "USD",
        paymentMethod: "card",
        paidAt: "2027-01-01T00:00:00.000Z",
      },
    });

    const [subAfterInit] = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, orgA.id));
    expect(subAfterInit!.status).toBe("active");
    expect(subAfterInit!.currentPeriodNumber).toBe(1);
    const period1End = subAfterInit!.currentPeriodEnd!;
    expect(period1End.toISOString().slice(0, 10)).toBe("2027-02-01");

    // 1. Cross-tenant renewal guard
    await expect(
      createRenewalSaleForSubscription({
        organizationId: orgB.id,
        actorUserId: "p12_owner_b",
        actorRole: "owner",
        correlationId: "p12_xtenant",
        subscriptionId: subAfterInit!.id,
      }),
    ).rejects.toThrow(NotFoundError);

    // 2. Early renewal (idempotent duplicate click reuses same sale!)
    const ren1 = await createRenewalSaleForSubscription({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_ren1",
      subscriptionId: subAfterInit!.id,
    });
    expect(ren1.reusedExistingSale).toBe(false);
    expect(ren1.sale.saleType).toBe("renewal");

    const ren1Dup = await createRenewalSaleForSubscription({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_ren1_dup",
      subscriptionId: subAfterInit!.id,
    });
    expect(ren1Dup.reusedExistingSale).toBe(true);
    expect(ren1Dup.sale.id).toBe(ren1.sale.id);

    // Paying renewal sale WITHOUT passing subscriptionId/renewalEventId auto-links via renewalSaleId!
    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_ren1_pay",
      input: {
        saleId: ren1.sale.id,
        amountMajor: "100.00",
        currency: "USD",
        paymentMethod: "bank_transfer",
        paidAt: "2027-01-20T00:00:00.000Z", // Early: 12 days before Feb 1
      },
    });

    const [subAfterEarly] = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, subAfterInit!.id));
    expect(subAfterEarly!.currentPeriodNumber).toBe(2);
    // Must stack onto Feb 1 -> Mar 1 (zero lost days!)
    expect(subAfterEarly!.currentPeriodStart!.toISOString().slice(0, 10)).toBe("2027-02-01");
    expect(subAfterEarly!.currentPeriodEnd!.toISOString().slice(0, 10)).toBe("2027-03-01");

    // Zero duplicate subscriptions created
    const allSubs = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, orgA.id));
    expect(allSubs.length).toBe(1);

    // Verify renewal_confirmed notification went strictly to admin email, NEVER customer email
    const notifs = await harness.db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgA.id));
    expect(notifs.length).toBeGreaterThanOrEqual(1);
    expect(notifs.every((n) => n.recipient === "ops-p12@alpha.test")).toBe(true);
    expect(notifs.some((n) => n.recipient === "buyer-private@example.com")).toBe(false);

    // 3. Simulate expiry + lapsed renewal event for target period #3
    await harness.db
      .update(subscriptions)
      .set({ status: "expired" })
      .where(eq(subscriptions.id, subAfterInit!.id));

    await harness.db.insert(renewalEvents).values({
      organizationId: orgA.id,
      subscriptionId: subAfterInit!.id,
      targetPeriodNumber: 3,
      triggerSource: "automated_workflow",
      status: "lapsed",
      expectedAmountMinor: 10000n,
      currency: "USD",
      dueAt: new Date("2027-03-01T00:00:00.000Z"),
    });

    // Must NOT crash with ConflictError / 23505 on lapsed event!
    const reopened = await initiateManualRenewal({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_reopen",
      subscriptionId: subAfterInit!.id,
    });
    expect(reopened.status).toBe("awaiting_payment");

    // Creating renewal sale links to the reopened event cleanly
    const expRen = await createRenewalSaleForSubscription({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_exp_sale",
      subscriptionId: subAfterInit!.id,
    });
    expect(expRen.renewalEvent.id).toBe(reopened.id);

    // 4. Partial payment (40 of 100) must NOT reactivate subscription yet
    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_part1",
      input: {
        saleId: expRen.sale.id,
        amountMajor: "40.00",
        currency: "USD",
        paymentMethod: "cash",
        paidAt: "2027-03-10T00:00:00.000Z",
      },
    });

    const [subMidPay] = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, subAfterInit!.id));
    expect(subMidPay!.status).toBe("expired");
    expect(subMidPay!.currentPeriodNumber).toBe(2);

    // 5. Second payment (60 of 100) completes renewal & reactivates from payment date (2027-03-12)
    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_part2",
      input: {
        saleId: expRen.sale.id,
        amountMajor: "60.00",
        currency: "USD",
        paymentMethod: "mfs",
        paidAt: "2027-03-12T00:00:00.000Z",
      },
    });

    const [subAfterExp] = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, subAfterInit!.id));
    expect(subAfterExp!.status).toBe("active");
    expect(subAfterExp!.currentPeriodNumber).toBe(3);
    expect(subAfterExp!.currentPeriodStart!.toISOString().slice(0, 10)).toBe("2027-03-12");
    expect(subAfterExp!.currentPeriodEnd!.toISOString().slice(0, 10)).toBe("2027-04-12");

    // Period history preserved: 3 periods total (#1 completed, #2 completed, #3 active)
    const periods = await harness.db
      .select()
      .from(subscriptionPeriods)
      .where(eq(subscriptionPeriods.subscriptionId, subAfterInit!.id));
    expect(periods.length).toBe(3);

    // Renewal sales recorded properly (1 initial + 2 renewal = 3 sales total)
    const orgSales = await harness.db
      .select()
      .from(sales)
      .where(eq(sales.organizationId, orgA.id));
    expect(orgSales.length).toBe(3);

    // 6. Verify replacement-plan renewal updates active plan, price, billing cycle & full duration (3 months)
    const qtrPlan = await createPlan({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_pl_qtr",
      input: {
        productId: prod.id,
        name: "Quarterly",
        billingInterval: "month",
        intervalCount: 3,
        currency: "USD",
        priceMajor: "270.00",
        defaultGracePeriodDays: 3,
      },
    });

    await harness.db
      .update(subscriptions)
      .set({ status: "expired" })
      .where(eq(subscriptions.id, subAfterInit!.id));

    const qtrRen = await createRenewalSaleForSubscription({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_qtr_ren",
      subscriptionId: subAfterInit!.id,
      replacementPlanId: qtrPlan.id,
    });
    expect(qtrRen.sale.totalMinor).toBe(27000n);
    expect(qtrRen.renewalEvent.expectedAmountMinor).toBe(27000n);

    // Partial payment must NOT reactivate the expired subscription prematurely
    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_qtr_pay_partial",
      input: {
        saleId: qtrRen.sale.id,
        amountMajor: "100.00",
        currency: "USD",
        paymentMethod: "card",
        idempotencyKey: "p12_qtr_idem_1",
        paidAt: "2027-05-01T00:00:00.000Z",
      },
    });
    const [subAfterPartial] = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, subAfterInit!.id));
    expect(subAfterPartial!.status).toBe("expired");
    expect(subAfterPartial!.planId).toBe(plan.id);

    // Duplicate idempotency key must be blocked
    await expect(
      recordPayment({
        organizationId: orgA.id,
        actorUserId: "p12_owner_a",
        actorRole: "owner",
        correlationId: "p12_qtr_pay_dup",
        input: {
          saleId: qtrRen.sale.id,
          amountMajor: "100.00",
          currency: "USD",
          paymentMethod: "card",
          idempotencyKey: "p12_qtr_idem_1",
          paidAt: "2027-05-01T00:00:00.000Z",
        },
      }),
    ).rejects.toThrow(ConflictError);

    // Remaining payment activates subscription onto replacement Quarterly plan
    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_qtr_pay_final",
      input: {
        saleId: qtrRen.sale.id,
        amountMajor: "170.00",
        currency: "USD",
        paymentMethod: "card",
        idempotencyKey: "p12_qtr_idem_2",
        paidAt: "2027-05-01T00:00:00.000Z",
      },
    });

    const [subAfterQtr] = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, subAfterInit!.id));
    expect(subAfterQtr!.status).toBe("active");
    expect(subAfterQtr!.productId).toBe(prod.id);
    expect(subAfterQtr!.planId).toBe(qtrPlan.id);
    expect(subAfterQtr!.priceMinor).toBe(27000n);
    expect(subAfterQtr!.currency).toBe("USD");
    expect(subAfterQtr!.billingInterval).toBe("month");
    expect(subAfterQtr!.intervalCount).toBe(3);
    expect(subAfterQtr!.billingAnchorDay).toBe(1);
    expect(subAfterQtr!.currentPeriodStart!.toISOString().slice(0, 10)).toBe("2027-05-01");
    expect(subAfterQtr!.currentPeriodEnd!.toISOString().slice(0, 10)).toBe("2027-08-01");

    const periodsAfterQtr = await harness.db
      .select()
      .from(subscriptionPeriods)
      .where(eq(subscriptionPeriods.subscriptionId, subAfterInit!.id));
    const p1 = periodsAfterQtr.find((p) => p.periodNumber === 1);
    const p4 = periodsAfterQtr.find((p) => p.periodNumber === 4);
    expect(p1?.priceMinor).toBe(10000n);
    expect(p1?.status).toBe("completed");
    expect(p4?.priceMinor).toBe(27000n);
    expect(p4?.status).toBe("active");

    // 7. Canceled subscription cannot be renewed
    await cancelSubscription({
      organizationId: orgA.id,
      actorUserId: "p12_owner_a",
      actorRole: "owner",
      correlationId: "p12_cancel",
      subscriptionId: subAfterInit!.id,
      reason: "Customer closed account",
    });

    await expect(
      createRenewalSaleForSubscription({
        organizationId: orgA.id,
        actorUserId: "p12_owner_a",
        actorRole: "owner",
        correlationId: "p12_cancel_ren",
        subscriptionId: subAfterInit!.id,
      }),
    ).rejects.toThrow(ConflictError);
  });
});
