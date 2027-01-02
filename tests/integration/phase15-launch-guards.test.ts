import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { member, organization, user } from "@/db/schema";
import { encryptCredentialSecret } from "@/lib/credential-vault";
import { ConflictError, ValidationError } from "@/lib/errors";
import { createPlan, createProduct } from "@/modules/catalog/service";
import { createCustomer, setCustomerArchived } from "@/modules/customers/service";
import {
  createPurchaseOrder,
  createSupplier,
} from "@/modules/procurement/service";
import { createSale } from "@/modules/sales/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 15 launch guards & reliability checks", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const orgId = "org_p15_guards";
  const ownerId = "usr_p15_owner";

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
    await harness.db.insert(user).values({
      id: ownerId,
      name: "P15 Owner",
      email: "p15-owner@example.test",
      emailVerified: true,
    });
    await harness.db.insert(organization).values({
      id: orgId,
      name: "P15 Test Org",
      slug: "p15-test-org",
      baseCurrency: "USD",
      timezone: "UTC",
    });
    await harness.db.insert(member).values({
      id: "mem_p15_owner",
      organizationId: orgId,
      userId: ownerId,
      role: "owner",
    });
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("blocks new sales to archived customers and blocks mismatched PO item types", async () => {
    const cust = await createCustomer({
      organizationId: orgId,
      actorUserId: ownerId,
      actorRole: "owner",
      correlationId: "p15_cust",
      input: {
        displayName: "Archived Buyer",
        email: "archived@example.test",
      },
    });
    await setCustomerArchived({
      organizationId: orgId,
      actorUserId: ownerId,
      actorRole: "owner",
      correlationId: "p15_arch",
      customerId: cust.customer.id,
      archived: true,
    });

    const digitalProd = await createProduct({
      organizationId: orgId,
      actorUserId: ownerId,
      actorRole: "owner",
      correlationId: "p15_dig",
      input: {
        sku: "P15-DIG",
        name: "Digital Tool",
        productType: "ai_tool",
        fulfillmentMode: "seat_assignment",
      },
    });
    const physicalProd = await createProduct({
      organizationId: orgId,
      actorUserId: ownerId,
      actorRole: "owner",
      correlationId: "p15_phy",
      input: {
        sku: "P15-PHY",
        name: "Physical Box",
        productType: "physical_membership",
        fulfillmentMode: "physical_access",
      },
    });
    const digPlan = await createPlan({
      organizationId: orgId,
      actorUserId: ownerId,
      actorRole: "owner",
      correlationId: "p15_plan",
      input: {
        productId: digitalProd.id,
        name: "Monthly",
        billingInterval: "month",
        intervalCount: 1,
        currency: "USD",
        priceMajor: "20.00",
        defaultGracePeriodDays: 3,
      },
    });

    await expect(
      createSale({
        organizationId: orgId,
        actorUserId: ownerId,
        actorRole: "owner",
        correlationId: "p15_sale_arch",
        input: {
          customerId: cust.customer.id,
          currency: "USD",
          items: [{ planId: digPlan.id, quantity: 1 }],
        },
      }),
    ).rejects.toThrow(ConflictError);

    const sup = await createSupplier({
      organizationId: orgId,
      actorUserId: ownerId,
      actorRole: "owner",
      correlationId: "p15_sup",
      input: {
        supplierCode: "P15-SUP",
        name: "Vendor One",
        supplierType: "digital_provider",
      },
    });

    await expect(
      createPurchaseOrder({
        organizationId: orgId,
        actorUserId: ownerId,
        actorRole: "owner",
        correlationId: "p15_po_bad1",
        input: {
          supplierId: sup.id,
          poNumber: "PO-BAD-1",
          currency: "USD",
          items: [
            {
              productId: physicalProd.id,
              itemType: "digital_account",
              description: "Wrong type physical",
              quantityOrdered: 1,
              unitCostMajor: "10.00",
            },
          ],
        },
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      createPurchaseOrder({
        organizationId: orgId,
        actorUserId: ownerId,
        actorRole: "owner",
        correlationId: "p15_po_bad2",
        input: {
          supplierId: sup.id,
          poNumber: "PO-BAD-2",
          currency: "USD",
          items: [
            {
              productId: digitalProd.id,
              itemType: "physical_stock",
              description: "Wrong type digital",
              quantityOrdered: 1,
              unitCostMajor: "10.00",
            },
          ],
        },
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("hides raw vault configuration details behind non-exposed ConfigurationError (503)", () => {
    expect(() => encryptCredentialSecret("secret", "bad-key")).toThrow(
      expect.objectContaining({
        code: "CONFIGURATION_ERROR",
        statusCode: 503,
        exposeMessage: false,
      }),
    );
  });
});
