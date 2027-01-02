import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  customers,
  organizationIntegrations,
  products,
  user,
} from "@/db/schema";
import { ForbiddenError } from "@/lib/errors";
import {
  DEMO_ORG_ID,
  resetDemoOrganizationData,
  seedDemoEnvironment,
} from "@/modules/demo/seed-demo";
import {
  resolveOrganizationEmailCredentials,
  resolveOrganizationTelegramCredentials,
} from "@/modules/integrations/provider-resolver";
import {
  disconnectIntegration,
  listOrganizationIntegrationsForTenant,
  maskSecret,
  testResendIntegration,
  testTelegramIntegration,
  upsertResendIntegration,
  upsertTelegramIntegration,
} from "@/modules/integrations/service";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 8 BYOK Integrations, Tenant Isolation & Demo Environment Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  const testVaultKey = crypto.randomBytes(32).toString("base64");

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("encrypts BYOK credentials, isolates tenants, enforces RBAC, mocks provider tests, and resets demo safely", async () => {
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "p8_u_a",
        name: "Org A Owner",
        email: "p8-a@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "p8_u_b",
        name: "Org B Owner",
        email: "p8-b@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "p8_u_a",
      correlationId: "req_p8_oa",
      input: {
        name: "Org A BYOK",
        slug: "org-a-byok-p8",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });
    const orgB = await createOrganizationWithOwner({
      actorUserId: "p8_u_b",
      correlationId: "req_p8_ob",
      input: {
        name: "Org B BYOK",
        slug: "org-b-byok-p8",
        baseCurrency: "BDT",
        timezone: "Asia/Dhaka",
      },
    });

    // 1. Secret masking
    expect(maskSecret("re_live_1234567890abcd")).toBe("re_****abcd");

    // 2. RBAC: staff cannot save/disconnect integrations
    await expect(
      upsertResendIntegration({
        organizationId: orgA.id,
        actorUserId: "p8_u_a",
        actorRole: "staff",
        correlationId: "req_p8_deny",
        encryptionKeyOverride: testVaultKey,
        input: {
          apiKey: "re_secret_org_a_9999",
          senderEmail: "billing@orga.test",
          senderName: "Org A Billing",
          isEnabled: true,
        },
      }),
    ).rejects.toThrow(ForbiddenError);

    // 3. Save Org A Resend & Telegram credentials (encrypted)
    const savedResend = await upsertResendIntegration({
      organizationId: orgA.id,
      actorUserId: "p8_u_a",
      actorRole: "owner",
      correlationId: "req_p8_res_save",
      encryptionKeyOverride: testVaultKey,
      input: {
        apiKey: "re_secret_org_a_9999",
        senderEmail: "billing@orga.test",
        senderName: "Org A Billing",
        isEnabled: true,
      },
    });
    expect(savedResend.maskedSecret).toBe("re_****9999");

    // Plaintext key must NEVER exist in DB
    const [rawRow] = await harness.db
      .select()
      .from(organizationIntegrations)
      .where(eq(organizationIntegrations.organizationId, orgA.id));
    expect(rawRow!.encryptedSecret).not.toContain("re_secret_org_a_9999");
    expect(rawRow!.encryptedSecret!.startsWith("v1:")).toBe(true);

    // 4. Tenant Isolation: Org B must NEVER resolve Org A's credentials
    const resolvedForA = await resolveOrganizationEmailCredentials({
      organizationId: orgA.id,
      encryptionKeyOverride: testVaultKey,
    });
    expect(resolvedForA.source).toBe("byok");
    expect(resolvedForA.apiKey).toBe("re_secret_org_a_9999");

    const resolvedForB = await resolveOrganizationEmailCredentials({
      organizationId: orgB.id,
      encryptionKeyOverride: testVaultKey,
    });
    expect(resolvedForB.source).toBe("unconfigured");
    expect(resolvedForB.apiKey).toBeUndefined();

    // 5. Mocked provider tests (no real network call)
    const mockResendFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ name: "orga.test", status: "verified" }],
      }),
    });
    const resTest = await testResendIntegration({
      organizationId: orgA.id,
      actorUserId: "p8_u_a",
      actorRole: "owner",
      correlationId: "req_p8_res_test",
      encryptionKeyOverride: testVaultKey,
      fetchImpl: mockResendFetch as unknown as typeof fetch,
    });
    expect(resTest.ok).toBe(true);
    expect(resTest.domainVerified).toBe(true);

    await upsertTelegramIntegration({
      organizationId: orgA.id,
      actorUserId: "p8_u_a",
      actorRole: "admin",
      correlationId: "req_p8_tg_save",
      encryptionKeyOverride: testVaultKey,
      input: { botToken: "123456:ABCDEF_ORG_A_TOKEN", isEnabled: true },
    });
    const mockTgFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        result: { id: 42, username: "OrgABot", first_name: "Org A Bot" },
      }),
    });
    const tgTest = await testTelegramIntegration({
      organizationId: orgA.id,
      actorUserId: "p8_u_a",
      actorRole: "admin",
      correlationId: "req_p8_tg_test",
      encryptionKeyOverride: testVaultKey,
      fetchImpl: mockTgFetch as unknown as typeof fetch,
    });
    expect(tgTest.ok).toBe(true);
    expect(tgTest.botUsername).toBe("OrgABot");

    const tgResolvedB = await resolveOrganizationTelegramCredentials({
      organizationId: orgB.id,
      encryptionKeyOverride: testVaultKey,
    });
    expect(tgResolvedB.source).toBe("unconfigured");

    // 6. Disconnect clears stored secrets
    await disconnectIntegration({
      organizationId: orgA.id,
      actorUserId: "p8_u_a",
      actorRole: "owner",
      correlationId: "req_p8_disc",
      provider: "resend",
    });
    const viewsA = await listOrganizationIntegrationsForTenant({
      organizationId: orgA.id,
      actorRole: "owner",
    });
    expect(viewsA.find((v) => v.provider === "resend")?.status).toBe(
      "not_connected",
    );
    expect(viewsA.find((v) => v.provider === "resend")?.maskedSecret).toBeNull();

    // 7. Demo Environment: idempotency, simulated checks never call fetch, safe reset
    const seed1 = await seedDemoEnvironment({
      allowDemoSeed: true,
      encryptionKeyOverride: testVaultKey,
    });
    expect(seed1.alreadySeeded).toBe(false);
    expect(seed1.counts?.products).toBe(12);
    expect(seed1.counts?.customers).toBe(12);

    const seed2 = await seedDemoEnvironment({
      allowDemoSeed: true,
      encryptionKeyOverride: testVaultKey,
    });
    expect(seed2.alreadySeeded).toBe(true);

    // Simulated demo test never invokes fetch
    const neverCalledFetch = vi.fn();
    const demoTest = await testResendIntegration({
      organizationId: DEMO_ORG_ID,
      actorUserId: "p8_u_a",
      actorRole: "owner",
      correlationId: "req_p8_demo_test",
      fetchImpl: neverCalledFetch as unknown as typeof fetch,
    });
    expect(demoTest.simulated).toBe(true);
    expect(neverCalledFetch).not.toHaveBeenCalled();

    // Add a customer in Org A to prove reset NEVER affects other tenants
    await harness.db.insert(customers).values({
      organizationId: orgA.id,
      customerCode: "ORGA-KEEP",
      displayName: "Keep Me",
    });

    await resetDemoOrganizationData();
    const demoProductsAfterReset = await harness.db
      .select()
      .from(products)
      .where(eq(products.organizationId, DEMO_ORG_ID));
    expect(demoProductsAfterReset).toHaveLength(0);

    const orgACustomersAfterReset = await harness.db
      .select()
      .from(customers)
      .where(eq(customers.organizationId, orgA.id));
    expect(orgACustomersAfterReset).toHaveLength(1);
  });
});
