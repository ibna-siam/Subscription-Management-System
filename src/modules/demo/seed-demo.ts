import { eq } from "drizzle-orm";
import { type DbExecutor, getPoolDb } from "@/db/client";
import {
  activityLogs,
  customers,
  digitalAccounts,
  inventoryItems,
  member,
  notifications,
  notificationSettings,
  organization,
  organizationIntegrations,
  payments,
  plans,
  products,
  purchaseOrderItems,
  purchaseOrders,
  refunds,
  renewalEvents,
  resourceAllocations,
  saleItems,
  sales,
  stockMovements,
  subscriptionPeriods,
  subscriptions,
  supplierPayments,
  suppliers,
  user,
} from "@/db/schema";
import { encryptCredentialSecret } from "@/lib/credential-vault";

export const DEMO_ORG_ID = "org_demo_sandbox_001";
export const DEMO_ORG_SLUG = "subscription-business-demo";
export const DEMO_ORG_NAME = "Subscription Business Demo";

const DEMO_USERS = [
  { id: "usr_demo_owner_8", name: "Demo Owner", email: "demo@staging.local", role: "owner" },
  { id: "usr_demo_admin_8", name: "Amina Rahman (Demo Admin)", email: "admin@demo.staging.local", role: "admin" },
  { id: "usr_demo_mgr_8", name: "Tariq Hasan (Demo Manager)", email: "manager@demo.staging.local", role: "manager" },
  { id: "usr_demo_staff_8", name: "Nadia Karim (Demo Staff)", email: "staff@demo.staging.local", role: "staff" },
  { id: "usr_demo_view_8", name: "Rafiq Islam (Demo Viewer)", email: "viewer@demo.staging.local", role: "viewer" },
] as const;

const DEMO_PRODUCTS = [
  { sku: "DEMO-NETFLIX", name: "Netflix Premium (Demo)", type: "entertainment", mode: "seat_assignment", provider: "Netflix", monthlyMinor: 600n, yearlyMinor: 6500n },
  { sku: "DEMO-SPOTIFY", name: "Spotify Premium (Demo)", type: "entertainment", mode: "seat_assignment", provider: "Spotify", monthlyMinor: 400n, yearlyMinor: 4200n },
  { sku: "DEMO-YOUTUBE", name: "YouTube Premium (Demo)", type: "entertainment", mode: "seat_assignment", provider: "Google", monthlyMinor: 450n, yearlyMinor: 4800n },
  { sku: "DEMO-CHATGPT", name: "ChatGPT Plus (Demo)", type: "ai_tool", mode: "seat_assignment", provider: "OpenAI", monthlyMinor: 2000n, yearlyMinor: 22000n },
  { sku: "DEMO-CLAUDE", name: "Claude Pro (Demo)", type: "ai_tool", mode: "seat_assignment", provider: "Anthropic", monthlyMinor: 2000n, yearlyMinor: 22000n },
  { sku: "DEMO-GEMINI", name: "Google Gemini Advanced (Demo)", type: "ai_tool", mode: "seat_assignment", provider: "Google", monthlyMinor: 1999n, yearlyMinor: 21500n },
  { sku: "DEMO-M365", name: "Microsoft 365 Personal (Demo)", type: "software_license", mode: "license_key", provider: "Microsoft", monthlyMinor: 700n, yearlyMinor: 7000n },
  { sku: "DEMO-CANVA", name: "Canva Pro (Demo)", type: "software_license", mode: "seat_assignment", provider: "Canva", monthlyMinor: 1200n, yearlyMinor: 11900n },
  { sku: "DEMO-COFFEE", name: "Monthly Coffee Box (Demo)", type: "physical_membership", mode: "physical_access", provider: null, monthlyMinor: 2800n, yearlyMinor: 30000n },
  { sku: "DEMO-TEA", name: "Premium Tea Subscription (Demo)", type: "physical_membership", mode: "physical_access", provider: null, monthlyMinor: 2200n, yearlyMinor: 23500n },
  { sku: "DEMO-SKINCARE", name: "Monthly Skincare Box (Demo)", type: "physical_membership", mode: "physical_access", provider: null, monthlyMinor: 3500n, yearlyMinor: 38000n },
  { sku: "DEMO-FITNESS", name: "Fitness Supplement Box (Demo)", type: "physical_membership", mode: "physical_access", provider: null, monthlyMinor: 4200n, yearlyMinor: 45000n },
] as const;

const DEMO_CUSTOMERS = [
  { code: "DEMO-C01", name: "Arif Ahmed", company: "Dhaka Digital Co.", email: "arif@demo.example.com", phone: "+8801700000001" },
  { code: "DEMO-C02", name: "Sadia Noor", company: "Noor Creative Studio", email: "sadia@demo.example.com", phone: "+8801700000002" },
  { code: "DEMO-C03", name: "Imran Hossain", company: null, email: "imran@demo.example.com", phone: "+8801700000003" },
  { code: "DEMO-C04", name: "Farhana Yasmin", company: "BrightPath Labs", email: "farhana@demo.example.com", phone: "+8801700000004" },
  { code: "DEMO-C05", name: "Kamrul Islam", company: "Delta Media", email: "kamrul@demo.example.com", phone: "+8801700000005" },
  { code: "DEMO-C06", name: "Mehedi Hasan", company: null, email: "mehedi@demo.example.com", phone: "+8801700000006" },
  { code: "DEMO-C07", name: "Taslima Begum", company: "Apex Learning", email: "taslima@demo.example.com", phone: "+8801700000007" },
  { code: "DEMO-C08", name: "Nabil Chowdhury", company: "NorthStar Ops", email: "nabil@demo.example.com", phone: "+8801700000008" },
  { code: "DEMO-C09", name: "Ruma Akter", company: null, email: "ruma@demo.example.com", phone: "+8801700000009" },
  { code: "DEMO-C10", name: "Zarin Tasnim", company: "Studio Zero", email: "zarin@demo.example.com", phone: "+8801700000010" },
  { code: "DEMO-C11", name: "Sajid Mahmud", company: "Metro Cloud", email: "sajid@demo.example.com", phone: "+8801700000011" },
  { code: "DEMO-C12", name: "Lamia Sultana", company: null, email: "lamia@demo.example.com", phone: "+8801700000012" },
] as const;

const DEMO_SUPPLIERS = [
  { code: "DEMO-SUP-01", name: "CloudSeat Wholesale (Demo)", type: "digital_provider", email: "wholesale@demo-sup.example.com" },
  { code: "DEMO-SUP-02", name: "AI License Hub (Demo)", type: "digital_provider", email: "licenses@demo-sup.example.com" },
  { code: "DEMO-SUP-03", name: "Bengal Roasters Co. (Demo)", type: "physical_supplier", email: "supply@demo-roasters.example.com" },
  { code: "DEMO-SUP-04", name: "VitalBox Fulfillment (Demo)", type: "physical_supplier", email: "orders@demo-vital.example.com" },
] as const;

/**
 * Safely clears ONLY records belonging to DEMO_ORG_ID.
 * Refuses to operate on any other organization.
 */
export async function resetDemoOrganizationData(
  executor?: DbExecutor,
): Promise<{ clearedOrgId: string }> {
  const db = executor ?? getPoolDb();

  // Reverse FK dependency order, strictly scoped to DEMO_ORG_ID
  await db.delete(notifications).where(eq(notifications.organizationId, DEMO_ORG_ID));
  await db.delete(notificationSettings).where(eq(notificationSettings.organizationId, DEMO_ORG_ID));
  await db.delete(organizationIntegrations).where(eq(organizationIntegrations.organizationId, DEMO_ORG_ID));
  await db.delete(resourceAllocations).where(eq(resourceAllocations.organizationId, DEMO_ORG_ID));
  await db.delete(stockMovements).where(eq(stockMovements.organizationId, DEMO_ORG_ID));
  await db.delete(inventoryItems).where(eq(inventoryItems.organizationId, DEMO_ORG_ID));
  await db.delete(digitalAccounts).where(eq(digitalAccounts.organizationId, DEMO_ORG_ID));
  await db.delete(supplierPayments).where(eq(supplierPayments.organizationId, DEMO_ORG_ID));
  await db.delete(purchaseOrderItems).where(eq(purchaseOrderItems.organizationId, DEMO_ORG_ID));
  await db.delete(purchaseOrders).where(eq(purchaseOrders.organizationId, DEMO_ORG_ID));
  await db.delete(suppliers).where(eq(suppliers.organizationId, DEMO_ORG_ID));
  await db.delete(renewalEvents).where(eq(renewalEvents.organizationId, DEMO_ORG_ID));
  await db.delete(subscriptionPeriods).where(eq(subscriptionPeriods.organizationId, DEMO_ORG_ID));
  await db.delete(refunds).where(eq(refunds.organizationId, DEMO_ORG_ID));
  await db.delete(payments).where(eq(payments.organizationId, DEMO_ORG_ID));
  await db.delete(subscriptions).where(eq(subscriptions.organizationId, DEMO_ORG_ID));
  await db.delete(saleItems).where(eq(saleItems.organizationId, DEMO_ORG_ID));
  await db.delete(sales).where(eq(sales.organizationId, DEMO_ORG_ID));
  await db.delete(plans).where(eq(plans.organizationId, DEMO_ORG_ID));
  await db.delete(products).where(eq(products.organizationId, DEMO_ORG_ID));
  await db.delete(customers).where(eq(customers.organizationId, DEMO_ORG_ID));
  await db.delete(activityLogs).where(eq(activityLogs.organizationId, DEMO_ORG_ID));

  return { clearedOrgId: DEMO_ORG_ID };
}

/**
 * Idempotently seeds the isolated "Subscription Business Demo" organization.
 * NEVER run this against the production `main` branch.
 */
export async function seedDemoEnvironment(params: {
  allowDemoSeed: boolean;
  executor?: DbExecutor;
  encryptionKeyOverride?: string;
}) {
  if (!params.allowDemoSeed) {
    throw new Error(
      "Refusing to seed demo data without explicit allowDemoSeed: true flag.",
    );
  }

  const db = params.executor ?? getPoolDb();
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;

  // 1. Organization
  await db
    .insert(organization)
    .values({
      id: DEMO_ORG_ID,
      name: DEMO_ORG_NAME,
      slug: DEMO_ORG_SLUG,
      baseCurrency: "USD",
      baseCurrencyLockedAt: now,
      timezone: "UTC",
      contactEmail: "demo@example.com",
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  // 2. Demo RBAC users & memberships (preserving existing demo@staging.local if present)
  let ownerUserId: string | null = null;
  for (const u of DEMO_USERS) {
    const [existingUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, u.email))
      .limit(1);

    let uid = existingUser?.id;
    if (!uid) {
      await db
        .insert(user)
        .values({
          id: u.id,
          name: u.name,
          email: u.email,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      uid = u.id;
    }

    if (u.role === "owner") ownerUserId = uid;

    await db
      .insert(member)
      .values({
        id: `mem_demo_${u.role}_8`,
        organizationId: DEMO_ORG_ID,
        userId: uid,
        role: u.role,
        createdAt: now,
      })
      .onConflictDoNothing();
  }

  // Check if already seeded (idempotent guard)
  const existingProducts = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.organizationId, DEMO_ORG_ID))
    .limit(1);
  if (existingProducts.length > 0) {
    return {
      organizationId: DEMO_ORG_ID,
      slug: DEMO_ORG_SLUG,
      alreadySeeded: true,
    };
  }

  // 3. 12 Demo Products & Plans (Monthly + Yearly)
  const productRows: Array<{ id: string; sku: string; name: string; monthlyPlanId: string; monthlyMinor: bigint }> = [];
  for (const p of DEMO_PRODUCTS) {
    const [prod] = await db
      .insert(products)
      .values({
        organizationId: DEMO_ORG_ID,
        sku: p.sku,
        name: p.name,
        description: `Illustrative demo subscription product (${p.name}).`,
        productType: p.type,
        fulfillmentMode: p.mode,
        upstreamProviderName: p.provider,
        metadata: { isDemo: true },
        isActive: true,
      })
      .returning();

    const [monthlyPlan] = await db
      .insert(plans)
      .values({
        organizationId: DEMO_ORG_ID,
        productId: prod!.id,
        name: "Monthly",
        billingInterval: "month",
        intervalCount: 1,
        currency: "USD",
        priceMinor: p.monthlyMinor,
        defaultGracePeriodDays: 3,
        defaultRenewalMode: "automated_workflow",
        isActive: true,
      })
      .returning();

    await db.insert(plans).values([
      {
        organizationId: DEMO_ORG_ID,
        productId: prod!.id,
        name: "Quarterly",
        billingInterval: "month",
        intervalCount: 3,
        currency: "USD",
        priceMinor: p.monthlyMinor * 3n,
        defaultGracePeriodDays: 3,
        defaultRenewalMode: "automated_workflow",
        isActive: true,
      },
      {
        organizationId: DEMO_ORG_ID,
        productId: prod!.id,
        name: "6-Month",
        billingInterval: "month",
        intervalCount: 6,
        currency: "USD",
        priceMinor: (p.monthlyMinor * 6n * 95n) / 100n,
        defaultGracePeriodDays: 5,
        defaultRenewalMode: "automated_workflow",
        isActive: true,
      },
      {
        organizationId: DEMO_ORG_ID,
        productId: prod!.id,
        name: "Yearly",
        billingInterval: "year",
        intervalCount: 1,
        currency: "USD",
        priceMinor: p.yearlyMinor,
        defaultGracePeriodDays: 5,
        defaultRenewalMode: "automated_workflow",
        isActive: true,
      },
    ]);

    productRows.push({
      id: prod!.id,
      sku: p.sku,
      name: p.name,
      monthlyPlanId: monthlyPlan!.id,
      monthlyMinor: p.monthlyMinor,
    });
  }

  // 4. 12 Fictional Customers
  const custRows: Array<{ id: string; name: string }> = [];
  for (const c of DEMO_CUSTOMERS) {
    const [cust] = await db
      .insert(customers)
      .values({
        organizationId: DEMO_ORG_ID,
        customerCode: c.code,
        displayName: c.name,
        companyName: c.company,
        email: c.email,
        phone: c.phone,
        billingCurrency: "USD",
        timezone: "UTC",
        status: "active",
        notes: "Fictional demo customer record.",
      })
      .returning();
    custRows.push({ id: cust!.id, name: cust!.displayName });
  }

  // 5. Sales, Payments, Refunds, Subscriptions across lifecycle states
  const subStatuses = [
    "active",
    "active",
    "active",
    "pending_payment",
    "past_due",
    "expired",
    "paused",
    "canceled",
  ] as const;

  const seededSubIds: string[] = [];

  for (let i = 0; i < subStatuses.length; i += 1) {
    const st = subStatuses[i]!;
    const cust = custRows[i]!;
    const prod = productRows[i]!;
    const saleNum = `DEMO-SAL-00${i + 1}`;
    const isPaid = st === "active" || st === "paused" || st === "expired" || st === "canceled";
    const paidMinor = isPaid
      ? prod.monthlyMinor
      : st === "past_due"
        ? prod.monthlyMinor / 2n
        : 0n;
    const refundedMinor = st === "canceled" ? prod.monthlyMinor / 2n : 0n;

    const [sale] = await db
      .insert(sales)
      .values({
        organizationId: DEMO_ORG_ID,
        customerId: cust.id,
        saleNumber: saleNum,
        saleType: "initial",
        status:
          refundedMinor > 0n
            ? "partially_refunded"
            : paidMinor >= prod.monthlyMinor
              ? "paid"
              : paidMinor > 0n
                ? "partially_paid"
                : "open",
        currency: "USD",
        baseCurrencySnapshot: "USD",
        exchangeRateToBase: "1.00000000",
        subtotalMinor: prod.monthlyMinor,
        discountMinor: 0n,
        taxMinor: 0n,
        totalMinor: prod.monthlyMinor,
        totalBaseMinor: prod.monthlyMinor,
        paidMinor,
        refundedMinor,
        notes: "Demo transaction",
        createdBy: ownerUserId,
        postedAt: now,
      })
      .returning();

    const [si] = await db
      .insert(saleItems)
      .values({
        organizationId: DEMO_ORG_ID,
        saleId: sale!.id,
        productId: prod.id,
        planId: prod.monthlyPlanId,
        productNameSnapshot: prod.name,
        planNameSnapshot: "Monthly",
        billingIntervalSnapshot: "month",
        intervalCountSnapshot: 1,
        quantity: 1,
        currency: "USD",
        unitPriceMinor: prod.monthlyMinor,
        discountMinor: 0n,
        lineTotalMinor: prod.monthlyMinor,
        exchangeRateToBase: "1.00000000",
        lineTotalBaseMinor: prod.monthlyMinor,
        createSubscription: true,
      })
      .returning();

    let paymentId: string | null = null;
    if (paidMinor > 0n) {
      const [pay] = await db
        .insert(payments)
        .values({
          organizationId: DEMO_ORG_ID,
          saleId: sale!.id,
          customerId: cust.id,
          paymentReference: `DEMO-PAY-00${i + 1}`,
          idempotencyKey: `demo_pay_idem_${i + 1}`,
          paymentMethod: i % 2 === 0 ? "card" : "bank_transfer",
          status: refundedMinor > 0n ? "partially_refunded" : "recorded",
          currency: "USD",
          amountMinor: paidMinor,
          settledSaleCurrencyMinor: paidMinor,
          baseCurrencySnapshot: "USD",
          exchangeRateToBase: "1.00000000",
          amountBaseMinor: paidMinor,
          refundedMinor,
          paidAt: new Date(now.getTime() - (15 - i) * dayMs),
          recordedBy: ownerUserId,
        })
        .returning();
      paymentId = pay!.id;

      if (refundedMinor > 0n) {
        await db.insert(refunds).values({
          organizationId: DEMO_ORG_ID,
          paymentId: pay!.id,
          saleId: sale!.id,
          refundReference: `DEMO-REF-00${i + 1}`,
          idempotencyKey: `demo_ref_idem_${i + 1}`,
          status: "recorded",
          currency: "USD",
          amountMinor: refundedMinor,
          baseCurrencySnapshot: "USD",
          exchangeRateToBase: "1.00000000",
          amountBaseMinor: refundedMinor,
          reason: "Demo partial cancellation refund",
          refundedAt: new Date(now.getTime() - 2 * dayMs),
          recordedBy: ownerUserId,
        });
      }
    }

    const startAt = new Date(now.getTime() - 20 * dayMs);
    const endAt =
      st === "expired"
        ? new Date(now.getTime() - 5 * dayMs)
        : st === "past_due"
          ? new Date(now.getTime() - 2 * dayMs)
          : i === 0
            ? new Date(now.getTime() + 4 * dayMs) // Upcoming renewal within 7d
            : new Date(now.getTime() + 25 * dayMs);

    const [sub] = await db
      .insert(subscriptions)
      .values({
        organizationId: DEMO_ORG_ID,
        customerId: cust.id,
        productId: prod.id,
        planId: prod.monthlyPlanId,
        initialSaleItemId: si!.id,
        status: st,
        renewalMode: "automated_workflow",
        currency: "USD",
        priceMinor: prod.monthlyMinor,
        billingInterval: "month",
        intervalCount: 1,
        gracePeriodDays: 3,
        currentPeriodNumber: isPaid ? 1 : 0,
        currentPeriodStart: isPaid ? startAt : null,
        currentPeriodEnd: isPaid ? endAt : null,
        pausedAt: st === "paused" ? new Date(now.getTime() - dayMs) : null,
        canceledAt: st === "canceled" ? new Date(now.getTime() - 2 * dayMs) : null,
        cancelReason: st === "canceled" ? "Demo cancellation example" : null,
        fulfillmentStatus: isPaid ? "fulfilled" : "pending",
      })
      .returning();

    seededSubIds.push(sub!.id);

    if (isPaid) {
      await db.insert(subscriptionPeriods).values({
        organizationId: DEMO_ORG_ID,
        subscriptionId: sub!.id,
        saleId: sale!.id,
        paymentId,
        periodNumber: 1,
        startsAt: startAt,
        endsAt: endAt,
        status: st === "expired" ? "expired" : st === "canceled" ? "canceled" : "active",
        currency: "USD",
        priceMinor: prod.monthlyMinor,
        baseCurrencySnapshot: "USD",
        exchangeRateToBase: "1.00000000",
        priceBaseMinor: prod.monthlyMinor,
      });
    }

    if (i === 0) {
      await db.insert(renewalEvents).values({
        organizationId: DEMO_ORG_ID,
        subscriptionId: sub!.id,
        targetPeriodNumber: 2,
        triggerSource: "automated_workflow",
        status: "awaiting_payment",
        expectedAmountMinor: prod.monthlyMinor,
        currency: "USD",
        dueAt: endAt,
        followUpNote: "Demo upcoming renewal reminder",
      });
    }
  }

  // 6. Demo Digital Accounts & Seat Allocations (synthetic encrypted secret)
  const syntheticEncrypted = params.encryptionKeyOverride
    ? encryptCredentialSecret(
        "demo_user=synthetic@example.invalid\ndemo_pass=NOT_A_REAL_PASSWORD",
        params.encryptionKeyOverride,
      )
    : process.env.RESOURCE_ENCRYPTION_KEY
      ? encryptCredentialSecret(
          "demo_user=synthetic@example.invalid\ndemo_pass=NOT_A_REAL_PASSWORD",
        )
      : null;

  const [acc1] = await db
    .insert(digitalAccounts)
    .values({
      organizationId: DEMO_ORG_ID,
      productId: productRows[0]!.id,
      planId: productRows[0]!.monthlyPlanId,
      accountIdentifier: "demo-pool-01@example.invalid",
      label: "Netflix Family Pool #1 (Demo)",
      providerName: "Netflix",
      status: "partially_allocated",
      seatCapacity: 4,
      occupiedSeats: 1,
      encryptedCredentials: syntheticEncrypted,
      purchaseCostMinor: 1500n,
      purchaseCurrency: "USD",
      purchasedAt: new Date(now.getTime() - 25 * dayMs),
      expiresAt: new Date(now.getTime() + 35 * dayMs),
      notes: "Synthetic demo account — never real credentials.",
      createdBy: ownerUserId,
    })
    .returning();

  await db.insert(digitalAccounts).values([
    {
      organizationId: DEMO_ORG_ID,
      productId: productRows[3]!.id,
      accountIdentifier: "demo-chatgpt-01@example.invalid",
      label: "ChatGPT Team Seat Pool (Demo)",
      providerName: "OpenAI",
      status: "fully_allocated",
      seatCapacity: 2,
      occupiedSeats: 2,
      purchaseCostMinor: 3200n,
      purchaseCurrency: "USD",
      expiresAt: new Date(now.getTime() + 6 * dayMs),
      createdBy: ownerUserId,
    },
    {
      organizationId: DEMO_ORG_ID,
      productId: productRows[4]!.id,
      accountIdentifier: "demo-claude-01@example.invalid",
      label: "Claude Pro Standby (Demo)",
      providerName: "Anthropic",
      status: "available",
      seatCapacity: 1,
      occupiedSeats: 0,
      purchaseCostMinor: 1600n,
      purchaseCurrency: "USD",
      createdBy: ownerUserId,
    },
    {
      organizationId: DEMO_ORG_ID,
      productId: productRows[5]!.id,
      accountIdentifier: "demo-gemini-suspended@example.invalid",
      label: "Gemini Suspended Example (Demo)",
      providerName: "Google",
      status: "suspended",
      seatCapacity: 1,
      occupiedSeats: 0,
      createdBy: ownerUserId,
    },
  ]);

  if (seededSubIds[0]) {
    await db.insert(resourceAllocations).values({
      organizationId: DEMO_ORG_ID,
      digitalAccountId: acc1!.id,
      subscriptionId: seededSubIds[0]!,
      customerId: custRows[0]!.id,
      status: "active",
      seatLabel: "Profile 1 (Demo)",
      startsAt: new Date(now.getTime() - 20 * dayMs),
      endsAt: new Date(now.getTime() + 4 * dayMs),
      allocatedBy: ownerUserId,
    });
  }

  // 7. Physical Inventory (in_stock, low_stock, out_of_stock) + movements
  const [invCoffee] = await db
    .insert(inventoryItems)
    .values({
      organizationId: DEMO_ORG_ID,
      productId: productRows[8]!.id,
      sku: "DEMO-INV-COFFEE",
      name: "Monthly Coffee Box Unit (Demo)",
      unit: "boxes",
      quantityOnHand: 24,
      lowStockThreshold: 10,
      status: "in_stock",
    })
    .returning();

  await db.insert(inventoryItems).values([
    {
      organizationId: DEMO_ORG_ID,
      productId: productRows[9]!.id,
      sku: "DEMO-INV-TEA",
      name: "Premium Tea Box Unit (Demo)",
      unit: "boxes",
      quantityOnHand: 4,
      lowStockThreshold: 5,
      status: "low_stock",
    },
    {
      organizationId: DEMO_ORG_ID,
      productId: productRows[10]!.id,
      sku: "DEMO-INV-SKIN",
      name: "Skincare Box Unit (Demo)",
      unit: "boxes",
      quantityOnHand: 0,
      lowStockThreshold: 5,
      status: "out_of_stock",
    },
    {
      organizationId: DEMO_ORG_ID,
      productId: productRows[11]!.id,
      sku: "DEMO-INV-FITNESS",
      name: "Fitness Supplement Box Unit (Demo)",
      unit: "boxes",
      quantityOnHand: 15,
      lowStockThreshold: 5,
      status: "in_stock",
    },
  ]);

  await db.insert(stockMovements).values([
    {
      organizationId: DEMO_ORG_ID,
      inventoryItemId: invCoffee!.id,
      movementType: "receive",
      quantityDelta: 30,
      balanceAfter: 30,
      reason: "Demo opening stock receipt",
      recordedBy: ownerUserId,
    },
    {
      organizationId: DEMO_ORG_ID,
      inventoryItemId: invCoffee!.id,
      movementType: "issue",
      quantityDelta: -6,
      balanceAfter: 24,
      reason: "Demo monthly box fulfillment",
      recordedBy: ownerUserId,
    },
  ]);

  // 8. 4 Suppliers + Purchase Orders + Supplier Payments
  const supRows: Array<{ id: string }> = [];
  for (const s of DEMO_SUPPLIERS) {
    const [sup] = await db
      .insert(suppliers)
      .values({
        organizationId: DEMO_ORG_ID,
        supplierCode: s.code,
        name: s.name,
        supplierType: s.type,
        status: "active",
        email: s.email,
        defaultCurrency: "USD",
      })
      .returning();
    supRows.push({ id: sup!.id });
  }

  const [po1] = await db
    .insert(purchaseOrders)
    .values({
      organizationId: DEMO_ORG_ID,
      supplierId: supRows[0]!.id,
      poNumber: "DEMO-PO-001",
      status: "received",
      currency: "USD",
      baseCurrencySnapshot: "USD",
      exchangeRateToBase: "1.00000000",
      totalMinor: 4700n,
      totalBaseMinor: 4700n,
      paidMinor: 2500n,
      orderedAt: new Date(now.getTime() - 25 * dayMs),
      createdBy: ownerUserId,
    })
    .returning();

  await db.insert(purchaseOrderItems).values({
    organizationId: DEMO_ORG_ID,
    purchaseOrderId: po1!.id,
    productId: productRows[0]!.id,
    itemType: "digital_account",
    description: "Demo Streaming Pool Acquisition",
    quantityOrdered: 1,
    quantityReceived: 1,
    seatCapacityPerUnit: 4,
    unitCostMinor: 4700n,
    lineTotalMinor: 4700n,
  });

  await db.insert(supplierPayments).values({
    organizationId: DEMO_ORG_ID,
    supplierId: supRows[0]!.id,
    purchaseOrderId: po1!.id,
    paymentReference: "DEMO-SP-001",
    idempotencyKey: "demo_sp_idem_001",
    paymentMethod: "bank_transfer",
    currency: "USD",
    amountMinor: 2500n,
    baseCurrencySnapshot: "USD",
    exchangeRateToBase: "1.00000000",
    amountBaseMinor: 2500n,
    paidAt: new Date(now.getTime() - 20 * dayMs),
    recordedBy: ownerUserId,
  });

  // 9. Demo Simulated BYOK Integrations (never calls real providers)
  await db.insert(organizationIntegrations).values([
    {
      organizationId: DEMO_ORG_ID,
      provider: "resend",
      status: "demo",
      isEnabled: true,
      isDemoSimulated: true,
      maskedSecret: "re_****DEMO",
      config: {
        senderEmail: "demo@example.invalid",
        senderName: "Subscription Business Demo",
        domainVerified: false,
      },
      lastTestedAt: now,
      lastTestStatus: "simulated_ok",
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    },
    {
      organizationId: DEMO_ORG_ID,
      provider: "telegram",
      status: "demo",
      isEnabled: true,
      isDemoSimulated: true,
      maskedSecret: "dem****DEMO",
      config: {
        botUsername: "DemoSubscriptionBot",
        webhookConfigured: false,
      },
      lastTestedAt: now,
      lastTestStatus: "simulated_ok",
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    },
  ]);

  // 10. Sample Delivery History Records (Simulated Admin-Only Alerts)
  await db.insert(notifications).values([
    {
      organizationId: DEMO_ORG_ID,
      customerId: custRows[0]!.id,
      subscriptionId: seededSubIds[0] ?? null,
      eventType: "expiry_7d",
      channel: "email",
      recipient: "admin@demo.staging.local",
      subject: "[DEMO Admin Alert] Upcoming expiry: Netflix Premium",
      bodyText: "Simulated admin-only alert — automated customer messaging is disabled.",
      idempotencyKey: "demo_notif_email_001",
      status: "skipped",
      lastError: "Demo simulated integration — no external email sent.",
    },
    {
      organizationId: DEMO_ORG_ID,
      customerId: custRows[0]!.id,
      subscriptionId: seededSubIds[0] ?? null,
      eventType: "payment_received",
      channel: "telegram",
      recipient: "demo_admin_chat_1001",
      bodyText: "Simulated admin-only Telegram alert — automated customer messaging is disabled.",
      idempotencyKey: "demo_notif_tg_001",
      status: "skipped",
      lastError: "Demo simulated integration — no external Telegram message sent.",
    },
  ]);

  return {
    organizationId: DEMO_ORG_ID,
    slug: DEMO_ORG_SLUG,
    alreadySeeded: false,
    counts: {
      products: DEMO_PRODUCTS.length,
      customers: DEMO_CUSTOMERS.length,
      suppliers: DEMO_SUPPLIERS.length,
      subscriptions: seededSubIds.length,
    },
  };
}
