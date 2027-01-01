import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as expiryMonitorPost } from "@/app/api/jobs/expiry-monitor/route";
import { POST as dispatcherPost } from "@/app/api/jobs/notification-dispatcher/route";
import { POST as resendWebhookPost } from "@/app/api/webhooks/resend/route";
import { POST as telegramWebhookPost } from "@/app/api/webhooks/telegram/route";
import {
  timingSafeSecretEqual,
  verifyResendWebhookSignature,
} from "@/lib/crypto";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

function buildSvixSignature(params: {
  secret: string;
  svixId: string;
  svixTimestamp: string;
  rawBody: string;
}): string {
  const keyBytes = Buffer.from(params.secret.replace(/^whsec_/, ""), "base64");
  const signedPayload = `${params.svixId}.${params.svixTimestamp}.${params.rawBody}`;
  const sig = crypto
    .createHmac("sha256", keyBytes)
    .update(signedPayload)
    .digest("base64");
  return `v1,${sig}`;
}

describe("Phase 3 Security, Webhooks, Scheduler Auth & Health", () => {
  it("performs constant-time secret comparison safely", () => {
    expect(timingSafeSecretEqual("secret-123", "secret-123")).toBe(true);
    expect(timingSafeSecretEqual("secret-123", "secret-124")).toBe(false);
    expect(timingSafeSecretEqual("short", "longer-secret")).toBe(false);
    expect(timingSafeSecretEqual(null, "secret-123")).toBe(false);
    expect(timingSafeSecretEqual("", "")).toBe(false);
  });

  it("verifies valid Resend Svix webhook signatures and rejects tampering or stale timestamps", () => {
    const rawKey = crypto.randomBytes(24).toString("base64");
    const secret = `whsec_${rawKey}`;
    const svixId = "msg_test_001";
    const nowSec = Math.floor(Date.now() / 1000);
    const rawBody = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "re_123" },
    });

    const validSig = buildSvixSignature({
      secret,
      svixId,
      svixTimestamp: String(nowSec),
      rawBody,
    });

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp: String(nowSec),
        svixSignature: validSig,
        secret,
      }),
    ).toBe(true);

    // Tampered body rejected
    expect(
      verifyResendWebhookSignature({
        rawBody: rawBody.replace("re_123", "re_999"),
        svixId,
        svixTimestamp: String(nowSec),
        svixSignature: validSig,
        secret,
      }),
    ).toBe(false);

    // Expired timestamp (>5 min) rejected
    const staleSec = String(nowSec - 600);
    const staleSig = buildSvixSignature({
      secret,
      svixId,
      svixTimestamp: staleSec,
      rawBody,
    });
    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp: staleSec,
        svixSignature: staleSig,
        secret,
      }),
    ).toBe(false);
  });

  it("rejects unauthorized scheduler and webhook requests with 401", async () => {
    process.env.CRON_SECRET = "cron-test-secret-0123456789";
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${crypto.randomBytes(16).toString("base64")}`;
    process.env.TELEGRAM_WEBHOOK_SECRET = "tg-test-secret-0123456789";

    const jobReq = new NextRequest("http://localhost:3000/api/jobs/expiry-monitor", {
      method: "POST",
      headers: { authorization: "Bearer wrong-token" },
    });
    expect((await expiryMonitorPost(jobReq)).status).toBe(401);

    const dispatchReq = new NextRequest(
      "http://localhost:3000/api/jobs/notification-dispatcher",
      { method: "POST" },
    );
    expect((await dispatcherPost(dispatchReq)).status).toBe(401);

    const resendReq = new NextRequest("http://localhost:3000/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.delivered", data: { email_id: "re_1" } }),
    });
    expect((await resendWebhookPost(resendReq)).status).toBe(401);

    const tgReq = new NextRequest("http://localhost:3000/api/webhooks/telegram", {
      method: "POST",
      headers: { "x-telegram-bot-api-secret-token": "invalid" },
      body: JSON.stringify({ message: { text: "/start fake" } }),
    });
    expect((await telegramWebhookPost(tgReq)).status).toBe(401);
  });

  it("returns safe integration status flags from /api/health without exposing secrets", async () => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
    process.env.BETTER_AUTH_SECRET = "a".repeat(40);
    process.env.RESEND_API_KEY = "re_secret_do_not_expose";

    const req = new NextRequest("http://localhost:3000/api/health");
    const res = await healthGet(req);
    expect(res.status).toBe(200);

    const text = await res.text();
    expect(text).not.toContain("re_secret_do_not_expose");
    expect(text).not.toContain("postgresql://");

    const json = JSON.parse(text) as {
      data: {
        phase: string;
        integrations: {
          emailDelivery: string;
          telegramDelivery: string;
          schedulerAuth: string;
        };
      };
    };
    expect(json.data.phase).toBe("phase-3-production-readiness");
    expect(json.data.integrations.telegramDelivery).toBe("unconfigured_safe_mode");
  });
});
