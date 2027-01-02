import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  notifications,
  notificationSettings,
  organization,
  subscriptionPeriods,
  subscriptions,
  user,
} from "@/db/schema";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { createPlan, createProduct } from "@/modules/catalog/service";
import {
  bindTelegramChatByLinkToken,
  createCustomer,
  generateTelegramLinkToken,
  getCustomerDetailForTenant,
} from "@/modules/customers/service";
import { addExchangeRateEntry } from "@/modules/exchange-rates/service";
import {
  claimDueNotificationsAtomic,
  enqueueNotificationOutbox,
} from "@/modules/notifications/repository";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import {
  createSale,
  recordPayment,
  recordRefund,
} from "@/modules/sales/service";
import {
  getSubscriptionDetailForTenant,
  initiateManualRenewal,
  runExpiryMonitorJob,
} from "@/modules/subscriptions/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 2 Real-PostgreSQL Integration Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("enforces tenant isolation, FX snapshots, base-currency lock, partial payments, refunds, renewals, and outbox claiming", async () => {
    // Seed 2 users directly for clean isolated Phase 2 domain testing
    const now = new Date();
    await harness.db.insert(user).values([
      { id: "u_alpha", name: "Alpha Owner", email: "alpha@p2.test", emailVerified: true, createdAt: now, updatedAt: now },
      { id: "u_beta", name: "Beta Owner", email: "beta@p2.test", emailVerified: true, createdAt: now, updatedAt: now },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "u_alpha",
      correlationId: "req_p2_orgA",
      input: { name: "Alpha Ops", slug: "alpha-ops-p2", baseCurrency: "BDT", timezone: "Asia/Dhaka" },
    });
    const orgB = await createOrganizationWithOwner({
      actorUserId: "u_beta",
      correlationId: "req_p2_orgB",
      input: { name: "Beta Ops", slug: "beta-ops-p2", baseCurrency: "USD", timezone: "UTC" },
    });

    // Record FX rate in Org A: 1 USD = 120.00 BDT
    await addExchangeRateEntry({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_fx",
      input: {
        baseCurrency: "USD",
        quoteCurrency: "BDT",
        rate: "120.00",
        effectiveAt: "2027-01-01T00:00:00Z",
        rateSource: "manual",
      },
    });

    // 1. Customer CRUD + Telegram /start <token> binding + Cross-tenant IDOR denial
    const { customer: custA } = await createCustomer({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_c1",
      input: {
        displayName: "Rahim Chowdhury",
        email: "rahim@client.test",
        phone: "+8801711000001",
      },
    });

    await expect(
      getCustomerDetailForTenant({
        organizationId: orgB.id,
        actorRole: "owner",
        customerId: custA.id,
      }),
    ).rejects.toThrow(NotFoundError);

    const link = await generateTelegramLinkToken({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_tg",
      customerId: custA.id,
      botUsername: "TestSubBot",
    });
    expect(link.deepLinkUrl).toContain("https://t.me/TestSubBot?start=");

    const bound = await bindTelegramChatByLinkToken({
      rawToken: link.token,
      chatId: "99887766",
      telegramUsername: "rahim_tg",
      correlationId: "req_p2_tg_bind",
    });
    expect(bound?.id).toBe(custA.id);

    // Token is single-use: replaying must fail
    const replayed = await bindTelegramChatByLinkToken({
      rawToken: link.token,
      chatId: "11223344",
      correlationId: "req_p2_tg_replay",
    });
    expect(replayed).toBeNull();

    // 2. Product & Plan creation
    const prod = await createProduct({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_prod",
      input: {
        name: "AI Workspace Seat",
        productType: "ai_tool",
        fulfillmentMode: "seat_assignment",
        upstreamProviderName: "ExternalAI",
      },
    });

    const plan = await createPlan({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_plan",
      input: {
        productId: prod.id,
        name: "Monthly Seat",
        billingInterval: "month",
        intervalCount: 1,
        currency: "USD",
        priceMajor: "25.00",
        defaultGracePeriodDays: 3,
        defaultRenewalMode: "automated_workflow",
      },
    });

    // 3. Sale creation locks Org A base_currency_locked_at & captures immutable FX snapshot
    const saleRes = await createSale({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_sale",
      input: {
        customerId: custA.id,
        currency: "USD",
        items: [{ planId: plan.id, quantity: 1, createSubscription: true }],
      },
    });

    expect(saleRes.sale.totalMinor).toBe(2500n);
    // $25.00 * 120 = 3000.00 BDT = 300000 paisa
    expect(saleRes.sale.totalBaseMinor).toBe(300000n);
    expect(saleRes.subscriptions).toHaveLength(1);

    const [orgAAfterSale] = await harness.db
      .select()
      .from(organization)
      .where(eq(organization.id, orgA.id));
    expect(orgAAfterSale!.baseCurrencyLockedAt).not.toBeNull();

    const subId = saleRes.subscriptions[0]!.id;

    // 4. Partial payment keeps sale `partially_paid` & sub `pending_payment`
    const partialPay = await recordPayment({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "staff",
      correlationId: "req_p2_pay1",
      input: {
        saleId: saleRes.sale.id,
        amountMajor: "10.00",
        currency: "USD",
        paymentMethod: "mfs",
        paymentReference: "TRX-PARTIAL-1",
        idempotencyKey: "idem_pay_1",
        paidAt: "2027-01-01T10:00:00Z",
      },
    });
    expect(partialPay.saleStatus).toBe("partially_paid");

    // Duplicate idempotency key rejected
    await expect(
      recordPayment({
        organizationId: orgA.id,
        actorUserId: "u_alpha",
        actorRole: "staff",
        correlationId: "req_p2_pay1_dup",
        input: {
          saleId: saleRes.sale.id,
          amountMajor: "10.00",
          currency: "USD",
          paymentMethod: "mfs",
          idempotencyKey: "idem_pay_1",
          paidAt: "2027-01-01T10:00:00Z",
        },
      }),
    ).rejects.toThrow(ConflictError);

    // Final payment activates subscription & creates Period #1
    const finalPay = await recordPayment({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "owner",
      correlationId: "req_p2_pay2",
      input: {
        saleId: saleRes.sale.id,
        amountMajor: "15.00",
        currency: "USD",
        paymentMethod: "bank_transfer",
        paymentReference: "TRX-FINAL-2",
        paidAt: "2027-01-01T11:00:00Z",
      },
    });
    expect(finalPay.saleStatus).toBe("paid");

    const subDetail = await getSubscriptionDetailForTenant({
      organizationId: orgA.id,
      actorRole: "owner",
      subscriptionId: subId,
    });
    expect(subDetail.subscription.status).toBe("active");
    expect(subDetail.periods).toHaveLength(1);
    expect(subDetail.periods[0]!.periodNumber).toBe(1);

    // 5. Refund constraints & RBAC check
    await expect(
      recordRefund({
        organizationId: orgA.id,
        actorUserId: "u_alpha",
        actorRole: "staff",
        correlationId: "req_p2_ref_denied",
        input: {
          paymentId: finalPay.payment.id,
          amountMajor: "5.00",
          reason: "Unauthorized attempt",
          refundedAt: "2027-01-02T00:00:00Z",
        },
      }),
    ).rejects.toThrow(ForbiddenError);

    // Over-refund rejected
    await expect(
      recordRefund({
        organizationId: orgA.id,
        actorUserId: "u_alpha",
        actorRole: "owner",
        correlationId: "req_p2_ref_over",
        input: {
          paymentId: finalPay.payment.id,
          amountMajor: "20.00",
          reason: "Too high",
          refundedAt: "2027-01-02T00:00:00Z",
        },
      }),
    ).rejects.toThrow(ValidationError);

    const ref = await recordRefund({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "manager",
      correlationId: "req_p2_ref_ok",
      input: {
        paymentId: finalPay.payment.id,
        amountMajor: "5.00",
        reason: "Goodwill credit",
        refundedAt: "2027-01-02T00:00:00Z",
      },
    });
    expect(ref.amountMinor).toBe(500n);

    // 6. Duplicate manual renewal prevention & expiry monitor idempotency
    await initiateManualRenewal({
      organizationId: orgA.id,
      actorUserId: "u_alpha",
      actorRole: "staff",
      correlationId: "req_p2_ren1",
      subscriptionId: subId,
    });
    await expect(
      initiateManualRenewal({
        organizationId: orgA.id,
        actorUserId: "u_alpha",
        actorRole: "staff",
        correlationId: "req_p2_ren2",
        subscriptionId: subId,
      }),
    ).rejects.toThrow(ConflictError);

    // Configure admin-only staff alert recipient for expiry_7d (automated customer emails are disabled)
    await harness.db.insert(notificationSettings).values({
      organizationId: orgA.id,
      eventType: "expiry_7d",
      isEnabled: true,
      offsetDays: -7,
      emailEnabled: true,
      telegramEnabled: false,
      staffAlertEmail: "admin-alerts@alpha.test",
    });

    // Move period end forward check via expiry monitor 7 days before
    const subPeriodEnd = subDetail.subscription.currentPeriodEnd!;
    const sevenDaysBefore = new Date(
      subPeriodEnd.getTime() - 7 * 24 * 60 * 60 * 1000,
    );
    const job1 = await runExpiryMonitorJob({
      now: sevenDaysBefore,
      correlationId: "req_job_1",
    });
    expect(job1.notificationsEnqueued).toBeGreaterThanOrEqual(1);

    // Re-running expiry monitor is strictly idempotent (zero duplicate notifications)
    const job2 = await runExpiryMonitorJob({
      now: sevenDaysBefore,
      correlationId: "req_job_2",
    });
    expect(job2.notificationsEnqueued).toBe(0);

    // 7. Outbox idempotency, atomic claiming, and expired lease recovery
    const firstInsert = await enqueueNotificationOutbox(
      {
        organizationId: orgA.id,
        customerId: custA.id,
        eventType: "payment_due",
        channel: "email",
        recipient: "rahim@client.test",
        subject: "Due",
        bodyText: "Due body",
        idempotencyKey: "outbox_test_unique_key",
      },
      harness.db,
    );
    const duplicateInsert = await enqueueNotificationOutbox(
      {
        organizationId: orgA.id,
        customerId: custA.id,
        eventType: "payment_due",
        channel: "email",
        recipient: "rahim@client.test",
        subject: "Due",
        bodyText: "Due body",
        idempotencyKey: "outbox_test_unique_key",
      },
      harness.db,
    );
    expect(firstInsert).not.toBeNull();
    expect(duplicateInsert).toBeNull();

    const claimed1 = await claimDueNotificationsAtomic(
      {
        workerId: "w1",
        limit: 10,
        now: new Date(),
        leaseDurationSeconds: 60,
      },
      harness.db,
    );
    expect(claimed1.length).toBeGreaterThanOrEqual(1);

    // Immediate second claim sees 0 (already leased)
    const claimed2 = await claimDueNotificationsAtomic(
      {
        workerId: "w2",
        limit: 10,
        now: new Date(),
        leaseDurationSeconds: 60,
      },
      harness.db,
    );
    expect(claimed2.length).toBe(0);

    // Claiming AFTER lease expiry reclaims the stuck row cleanly
    const futureAfterLease = new Date(Date.now() + 120_000);
    const reclaimed = await claimDueNotificationsAtomic(
      {
        workerId: "w3",
        limit: 10,
        now: futureAfterLease,
        leaseDurationSeconds: 60,
      },
      harness.db,
    );
    expect(reclaimed.length).toBeGreaterThanOrEqual(1);

    // Verify historical period row count & Org B isolation
    const periodsInDb = await harness.db
      .select()
      .from(subscriptionPeriods)
      .where(eq(subscriptionPeriods.subscriptionId, subId));
    expect(periodsInDb).toHaveLength(1);

    const orgBSubs = await harness.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, orgB.id));
    expect(orgBSubs).toHaveLength(0);

    const orgBNotifs = await harness.db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgB.id));
    expect(orgBNotifs).toHaveLength(0);
  });
});
