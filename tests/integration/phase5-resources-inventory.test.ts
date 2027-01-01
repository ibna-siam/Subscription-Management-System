import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activityLogs, digitalAccounts, user } from "@/db/schema";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { createPlan, createProduct } from "@/modules/catalog/service";
import { createCustomer } from "@/modules/customers/service";
import {
  createInventoryItem,
  listInventoryForTenant,
  recordStockMovement,
} from "@/modules/inventory/service";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import {
  allocateSeatToSubscription,
  createDigitalAccount,
  getDigitalAccountDetailForTenant,
  releaseAllocation,
  revealDigitalAccountCredentials,
} from "@/modules/resources/service";
import { createSale } from "@/modules/sales/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 5 Real-PostgreSQL Resources & Inventory Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const testVaultKey = crypto.randomBytes(32).toString("base64");

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("manages encrypted accounts, seat capacity, release, RBAC reveal, physical stock, and tenant isolation", async () => {
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "p5_u_a",
        name: "P5 Owner A",
        email: "p5-a@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "p5_u_b",
        name: "P5 Owner B",
        email: "p5-b@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "p5_u_a",
      correlationId: "req_p5_oa",
      input: {
        name: "Alpha Resources",
        slug: "alpha-res-p5",
        baseCurrency: "BDT",
        timezone: "Asia/Dhaka",
      },
    });
    const orgB = await createOrganizationWithOwner({
      actorUserId: "p5_u_b",
      correlationId: "req_p5_ob",
      input: {
        name: "Beta Resources",
        slug: "beta-res-p5",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    const prodDigital = await createProduct({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_pd",
      input: {
        name: "ChatGPT Team Pool",
        productType: "ai_tool",
        fulfillmentMode: "seat_assignment",
        upstreamProviderName: "OpenAI",
      },
    });
    const planDigital = await createPlan({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_pl",
      input: {
        productId: prodDigital.id,
        name: "Monthly Seat",
        billingInterval: "month",
        intervalCount: 1,
        currency: "BDT",
        priceMajor: "1200.00",
        defaultGracePeriodDays: 2,
        defaultRenewalMode: "manual",
      },
    });

    const { customer: c1 } = await createCustomer({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_c1",
      input: { displayName: "Customer One", email: "c1@p5.test" },
    });
    const { customer: c2 } = await createCustomer({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_c2",
      input: { displayName: "Customer Two", email: "c2@p5.test" },
    });
    const { customer: c3 } = await createCustomer({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_c3",
      input: { displayName: "Customer Three", email: "c3@p5.test" },
    });

    const s1 = await createSale({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_s1",
      input: {
        customerId: c1.id,
        currency: "BDT",
        items: [{ planId: planDigital.id, quantity: 1, createSubscription: true }],
      },
    });
    const s2 = await createSale({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_s2",
      input: {
        customerId: c2.id,
        currency: "BDT",
        items: [{ planId: planDigital.id, quantity: 1, createSubscription: true }],
      },
    });
    const s3 = await createSale({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_s3",
      input: {
        customerId: c3.id,
        currency: "BDT",
        items: [{ planId: planDigital.id, quantity: 1, createSubscription: true }],
      },
    });

    const sub1 = s1.subscriptions[0]!.id;
    const sub2 = s2.subscriptions[0]!.id;
    const sub3 = s3.subscriptions[0]!.id;

    // 1. Create digital account with capacity=2 and encrypted credentials
    const plaintextCreds = "login=pool1@alpha.test\npass=UltraSecret#99";
    const acct = await createDigitalAccount({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_acc",
      encryptionKeyOverride: testVaultKey,
      input: {
        productId: prodDigital.id,
        planId: planDigital.id,
        label: "Team Pool #1",
        accountIdentifier: "pool1@alpha.test",
        providerName: "OpenAI",
        seatCapacity: 2,
        credentialsPlaintext: plaintextCreds,
      },
    });
    expect(acct.hasCredentials).toBe(true);

    // Ensure DB never stores plaintext password
    const [rawAcct] = await harness.db
      .select()
      .from(digitalAccounts)
      .where(eq(digitalAccounts.id, acct.id));
    expect(rawAcct!.encryptedCredentials).not.toContain("UltraSecret#99");
    expect(rawAcct!.encryptedCredentials!.startsWith("v1:")).toBe(true);

    // Cross-tenant IDOR denial
    await expect(
      getDigitalAccountDetailForTenant({
        organizationId: orgB.id,
        actorRole: "owner",
        accountId: acct.id,
      }),
    ).rejects.toThrow(NotFoundError);

    // Credential reveal RBAC: manager/staff/viewer denied, owner allowed & audited
    await expect(
      revealDigitalAccountCredentials({
        organizationId: orgA.id,
        actorUserId: "p5_u_a",
        actorRole: "manager",
        correlationId: "req_p5_rev_deny",
        accountId: acct.id,
        encryptionKeyOverride: testVaultKey,
      }),
    ).rejects.toThrow(ForbiddenError);

    const revealed = await revealDigitalAccountCredentials({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_rev_ok",
      accountId: acct.id,
      encryptionKeyOverride: testVaultKey,
    });
    expect(revealed.plaintext).toBe(plaintextCreds);

    const revealLogs = await harness.db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.action, "digital_account.credentials_revealed"));
    expect(revealLogs).toHaveLength(1);

    // 2. Seat allocations: available -> partially_allocated -> fully_allocated
    const alloc1 = await allocateSeatToSubscription({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "staff",
      correlationId: "req_p5_al1",
      digitalAccountId: acct.id,
      subscriptionId: sub1,
      seatLabel: "Seat A",
    });

    // Duplicate active allocation rejected
    await expect(
      allocateSeatToSubscription({
        organizationId: orgA.id,
        actorUserId: "p5_u_a",
        actorRole: "staff",
        correlationId: "req_p5_al1_dup",
        digitalAccountId: acct.id,
        subscriptionId: sub1,
      }),
    ).rejects.toThrow(ConflictError);

    await allocateSeatToSubscription({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "staff",
      correlationId: "req_p5_al2",
      digitalAccountId: acct.id,
      subscriptionId: sub2,
      seatLabel: "Seat B",
    });

    // Over-allocation rejected (capacity = 2)
    await expect(
      allocateSeatToSubscription({
        organizationId: orgA.id,
        actorUserId: "p5_u_a",
        actorRole: "staff",
        correlationId: "req_p5_al3_over",
        digitalAccountId: acct.id,
        subscriptionId: sub3,
      }),
    ).rejects.toThrow(ConflictError);

    const fullDetail = await getDigitalAccountDetailForTenant({
      organizationId: orgA.id,
      actorRole: "viewer",
      accountId: acct.id,
    });
    expect(fullDetail.account.status).toBe("fully_allocated");
    expect(fullDetail.account.occupiedSeats).toBe(2);

    // Release seat frees capacity and keeps history
    await releaseAllocation({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "staff",
      correlationId: "req_p5_rel1",
      allocationId: alloc1.id,
      reason: "Customer migrated",
    });
    const afterRelease = await getDigitalAccountDetailForTenant({
      organizationId: orgA.id,
      actorRole: "viewer",
      accountId: acct.id,
    });
    expect(afterRelease.account.status).toBe("partially_allocated");
    expect(afterRelease.account.occupiedSeats).toBe(1);
    expect(afterRelease.allocations).toHaveLength(2);

    // 3. Physical inventory CRUD, movements, low-stock, negative-stock guard
    const prodPhysical = await createProduct({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "owner",
      correlationId: "req_p5_pphys",
      input: {
        name: "Gym RFID Card",
        productType: "physical_membership",
        fulfillmentMode: "physical_access",
      },
    });
    const invItem = await createInventoryItem({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "manager",
      correlationId: "req_p5_inv1",
      input: {
        productId: prodPhysical.id,
        sku: "RFID-CARD-01",
        name: "Standard Access Card",
        unit: "cards",
        initialQuantity: 10,
        lowStockThreshold: 5,
      },
    });
    expect(invItem.status).toBe("in_stock");

    const issued = await recordStockMovement({
      organizationId: orgA.id,
      actorUserId: "p5_u_a",
      actorRole: "staff",
      correlationId: "req_p5_iss1",
      input: {
        inventoryItemId: invItem.id,
        movementType: "issue",
        quantity: 6,
        reason: "Issued to walk-in members",
      },
    });
    expect(issued.item.quantityOnHand).toBe(4);
    expect(issued.item.status).toBe("low_stock");

    // Negative stock rejected
    await expect(
      recordStockMovement({
        organizationId: orgA.id,
        actorUserId: "p5_u_a",
        actorRole: "staff",
        correlationId: "req_p5_iss_over",
        input: {
          inventoryItemId: invItem.id,
          movementType: "issue",
          quantity: 10,
          reason: "Should fail",
        },
      }),
    ).rejects.toThrow(ValidationError);

    // Org B sees zero Org A inventory
    const orgBInv = await listInventoryForTenant({
      organizationId: orgB.id,
      actorRole: "owner",
    });
    expect(orgBInv.items).toHaveLength(0);
  });
});
