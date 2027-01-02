import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  customers,
  notifications,
  notificationSettings,
  user,
} from "@/db/schema";
import { enqueueDomainEventNotifications } from "@/modules/notifications/enqueue";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Admin-Only Notification Architecture Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("blocks customer automatic email/Telegram delivery and routes strictly to configured admin recipients", async () => {
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "an_u_a",
        name: "Org A Owner",
        email: "owner-a@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "an_u_b",
        name: "Org B Owner",
        email: "owner-b@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "an_u_a",
      correlationId: "an_org_a",
      input: {
        name: "Org A Alerts",
        slug: "org-a-alerts",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    const orgB = await createOrganizationWithOwner({
      actorUserId: "an_u_b",
      correlationId: "an_org_b",
      input: {
        name: "Org B Alerts",
        slug: "org-b-alerts",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    const [custA] = await harness.db
      .insert(customers)
      .values({
        organizationId: orgA.id,
        customerCode: "AN-C01",
        displayName: "Customer Alice",
        email: "alice-customer@private.example.com",
        emailOptIn: true,
        telegramChatId: "999888777",
        telegramOptIn: true,
        status: "active",
      })
      .returning();

    // 1. Without staffAlertEmail / staffTelegramChatId configured -> 0 notifications queued
    const skippedCount = await enqueueDomainEventNotifications(
      {
        organizationId: orgA.id,
        organizationName: orgA.name,
        customerId: custA!.id,
        eventType: "expiry_7d",
        bucketKey: "no_admin_configured",
        variables: {
          productName: "ChatGPT Plus",
          planName: "Monthly",
          expiryDate: "2027-02-01",
          renewalAmount: "20.00 USD",
        },
      },
      harness.db,
    );
    expect(skippedCount).toBe(0);

    const rowsAfterSkip = await harness.db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgA.id));
    expect(rowsAfterSkip.length).toBe(0);

    // 2. Configure explicit admin/staff recipients for expiry_7d and payment_received
    await harness.db.insert(notificationSettings).values([
      {
        organizationId: orgA.id,
        eventType: "expiry_7d",
        isEnabled: true,
        offsetDays: -7,
        emailEnabled: true,
        telegramEnabled: true,
        staffAlertEmail: "ops-admin@org-a.example.com",
        staffTelegramChatId: "-100555666",
      },
      {
        organizationId: orgA.id,
        eventType: "payment_received",
        isEnabled: true,
        offsetDays: null,
        emailEnabled: true,
        telegramEnabled: false,
        staffAlertEmail: "finance-admin@org-a.example.com",
        staffTelegramChatId: null,
      },
    ]);

    const expiryCount = await enqueueDomainEventNotifications(
      {
        organizationId: orgA.id,
        organizationName: orgA.name,
        customerId: custA!.id,
        eventType: "expiry_7d",
        bucketKey: "with_admin_configured",
        variables: {
          productName: "ChatGPT Plus",
          planName: "Monthly",
          expiryDate: "2027-02-01",
          renewalAmount: "20.00 USD",
        },
      },
      harness.db,
    );
    expect(expiryCount).toBe(2);

    const paymentCount = await enqueueDomainEventNotifications(
      {
        organizationId: orgA.id,
        organizationName: orgA.name,
        customerId: custA!.id,
        eventType: "payment_received",
        bucketKey: "pay_001",
        variables: {
          amountPaid: "20.00 USD",
          paymentRef: "PAY-100",
          saleRef: "SAL-100",
          remainingBalance: "0.00 USD",
        },
      },
      harness.db,
    );
    expect(paymentCount).toBe(1);

    const orgANotifs = await harness.db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgA.id));
    expect(orgANotifs.length).toBe(3);

    // Verify customer contact details are NEVER used as recipients
    const recipients = orgANotifs.map((n) => n.recipient);
    expect(recipients).not.toContain("alice-customer@private.example.com");
    expect(recipients).not.toContain("999888777");
    expect(recipients).toContain("ops-admin@org-a.example.com");
    expect(recipients).toContain("-100555666");
    expect(recipients).toContain("finance-admin@org-a.example.com");

    // Verify customer display name appears inside admin alert body
    expect(orgANotifs.every((n) => n.bodyText.includes("Customer Alice"))).toBe(true);

    // 3. Verify cross-tenant isolation: Org B cannot receive Org A customer alerts
    const crossTenantCount = await enqueueDomainEventNotifications(
      {
        organizationId: orgB.id,
        organizationName: orgB.name,
        customerId: custA!.id,
        eventType: "expiry_7d",
        bucketKey: "cross_tenant_attempt",
        variables: {
          productName: "ChatGPT Plus",
        },
      },
      harness.db,
    );
    expect(crossTenantCount).toBe(0);

    const orgBNotifs = await harness.db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgB.id));
    expect(orgBNotifs.length).toBe(0);
  });
});
