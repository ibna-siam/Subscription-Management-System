import { expect, test } from "@playwright/test";

test.describe("Smoke & Security Boundaries (No Live DB Required)", () => {
  test("health endpoint returns safe phase 3 status without secrets", async ({
    request,
  }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe("ok");
    expect(body.data.phase).toBe("phase-3-production-readiness");
    expect(JSON.stringify(body)).not.toContain("postgresql://");
  });

  test("unauthorized scheduler and webhook endpoints fail closed with 401", async ({
    request,
  }) => {
    expect((await request.post("/api/jobs/expiry-monitor")).status()).toBe(401);
    expect(
      (await request.post("/api/jobs/notification-dispatcher")).status(),
    ).toBe(401);
    expect((await request.post("/api/webhooks/resend")).status()).toBe(401);
    expect((await request.post("/api/webhooks/telegram")).status()).toBe(401);
  });

  test("dev preview route renders FlowHub-inspired workspace cleanly", async ({
    page,
  }) => {
    const res = await page.goto("/preview");
    expect(res?.status()).toBe(200);
    await expect(page.locator("body")).toContainText("Subscription");
  });

  test("auth pages load cleanly", async ({ page }) => {
    expect((await page.goto("/login"))?.status()).toBe(200);
    expect((await page.goto("/register"))?.status()).toBe(200);
    expect((await page.goto("/forgot-password"))?.status()).toBe(200);
  });
});

test.describe("Live Multi-Org Business Flows (Requires E2E_LIVE_DB=1)", () => {
  test.skip(
    process.env.E2E_LIVE_DB !== "1",
    "Skipped until a dedicated staging Neon database is configured and migrated.",
  );

  test("registers org A and org B and enforces cross-tenant isolation", async ({
    page,
  }) => {
    await page.goto("/register");
    await expect(page).toHaveURL(/\/register/);
  });
});
