import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  withSystemJobTransaction,
  withTenantTransaction,
} from "@/db/client";
import {
  customers,
  organization,
  sales,
  user,
} from "@/db/schema";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 3 Real-PostgreSQL RLS Security Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();

    // Apply Phase 3 RLS SQL script
    const rlsPath = path.resolve(
      process.cwd(),
      "drizzle/manual/0002_rls_tenant_isolation.sql",
    );
    const rlsSql = fs.readFileSync(rlsPath, "utf8");
    await harness.client.exec(rlsSql);

    // Seed two users, two orgs, customers, and sales as table owner before switching roles
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "rls_u_a",
        name: "RLS Owner A",
        email: "rls-a@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rls_u_b",
        name: "RLS Owner B",
        email: "rls-b@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await harness.db.insert(organization).values([
      {
        id: "rls_org_a",
        name: "RLS Org A",
        slug: "rls-org-a",
        baseCurrency: "BDT",
        timezone: "Asia/Dhaka",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rls_org_b",
        name: "RLS Org B",
        slug: "rls-org-b",
        baseCurrency: "USD",
        timezone: "UTC",
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await harness.db.insert(customers).values([
      {
        id: "11111111-1111-4111-8111-111111111111",
        organizationId: "rls_org_a",
        customerCode: "CUST-A1",
        displayName: "Tenant A Customer",
        email: "cust-a@test.local",
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        organizationId: "rls_org_b",
        customerCode: "CUST-B1",
        displayName: "Tenant B Customer",
        email: "cust-b@test.local",
      },
    ]);

    await harness.db.insert(sales).values([
      {
        id: "33333333-3333-4333-8333-333333333333",
        organizationId: "rls_org_a",
        customerId: "11111111-1111-4111-8111-111111111111",
        saleNumber: "SALE-A1",
        currency: "BDT",
        baseCurrencySnapshot: "BDT",
        exchangeRateToBase: "1.00000000",
        subtotalMinor: 10000n,
        discountMinor: 0n,
        taxMinor: 0n,
        totalMinor: 10000n,
        totalBaseMinor: 10000n,
        paidMinor: 0n,
        refundedMinor: 0n,
        status: "open",
        createdBy: "rls_u_a",
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        organizationId: "rls_org_b",
        customerId: "22222222-2222-4222-8222-222222222222",
        saleNumber: "SALE-B1",
        currency: "USD",
        baseCurrencySnapshot: "USD",
        exchangeRateToBase: "1.00000000",
        subtotalMinor: 5000n,
        discountMinor: 0n,
        taxMinor: 0n,
        totalMinor: 5000n,
        totalBaseMinor: 5000n,
        paidMinor: 0n,
        refundedMinor: 0n,
        status: "open",
        createdBy: "rls_u_b",
      },
    ]);

    // Switch session to non-superuser NOBYPASSRLS role so PostgreSQL strictly enforces RLS
    await harness.client.exec("SET ROLE app_tenant_user;");
  });

  afterAll(async () => {
    try {
      await harness.client.exec("RESET ROLE;");
    } finally {
      await harness.cleanup();
    }
  });

  it("blocks reads and writes when no tenant context is set", async () => {
    const rows = await harness.db.select().from(customers);
    expect(rows).toHaveLength(0);

    await expect(
      harness.db.insert(customers).values({
        organizationId: "rls_org_a",
        customerCode: "CUST-NO-CTX",
        displayName: "Should Fail",
      }),
    ).rejects.toThrow();
  });

  it("isolates Org A from reading, updating, deleting, or inserting into Org B", async () => {
    // Org A can only see Org A
    const orgACustomers = await withTenantTransaction("rls_org_a", async (tx) =>
      tx.select().from(customers),
    );
    expect(orgACustomers).toHaveLength(1);
    expect(orgACustomers[0]!.organizationId).toBe("rls_org_a");

    // Org A trying to UPDATE Org B affects 0 rows
    const updatedB = await withTenantTransaction("rls_org_a", async (tx) =>
      tx
        .update(customers)
        .set({ displayName: "Tampered" })
        .where(eq(customers.id, "22222222-2222-4222-8222-222222222222"))
        .returning(),
    );
    expect(updatedB).toHaveLength(0);

    // Org A trying to DELETE Org B affects 0 rows
    const deletedB = await withTenantTransaction("rls_org_a", async (tx) =>
      tx
        .delete(customers)
        .where(eq(customers.id, "22222222-2222-4222-8222-222222222222"))
        .returning(),
    );
    expect(deletedB).toHaveLength(0);

    // Org A trying to INSERT a row claiming Org B fails WITH CHECK
    await expect(
      withTenantTransaction("rls_org_a", async (tx) =>
        tx.insert(customers).values({
          organizationId: "rls_org_b",
          customerCode: "CUST-SPOOF",
          displayName: "Spoofed Tenant",
        }),
      ),
    ).rejects.toThrow();

    // Context clears automatically after COMMIT (no leak on pooled connection)
    const afterCommitCtx = await harness.db.execute(
      sql`SELECT NULLIF(current_setting('app.current_org_id', true), '') AS org_id`,
    );
    const leakedOrgId = (
      afterCommitCtx as unknown as { rows?: Array<{ org_id: string | null }> }
    ).rows?.[0]?.org_id;
    expect(leakedOrgId ?? null).toBeNull();

    // Org B's row remains untouched
    const orgBCustomers = await withTenantTransaction("rls_org_b", async (tx) =>
      tx.select().from(customers),
    );
    expect(orgBCustomers).toHaveLength(1);
    expect(orgBCustomers[0]!.displayName).toBe("Tenant B Customer");
  });

  it("keeps concurrent tenant transactions isolated", async () => {
    const [resA, resB] = await Promise.all([
      withTenantTransaction("rls_org_a", async (tx) => tx.select().from(sales)),
      withTenantTransaction("rls_org_b", async (tx) => tx.select().from(sales)),
    ]);

    expect(resA).toHaveLength(1);
    expect(resA[0]!.saleNumber).toBe("SALE-A1");
    expect(resB).toHaveLength(1);
    expect(resB[0]!.saleNumber).toBe("SALE-B1");
  });

  it("allows expiry_monitor system scope on customers but keeps strict financial tables blocked", async () => {
    const visibleCustomers = await withSystemJobTransaction(
      "expiry_monitor",
      async (tx) => tx.select().from(customers),
    );
    expect(visibleCustomers).toHaveLength(2);

    const visibleSales = await withSystemJobTransaction(
      "expiry_monitor",
      async (tx) => tx.select().from(sales),
    );
    expect(visibleSales).toHaveLength(0);
  });
});
