import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  timingSafeSecretEqual,
  verifyResendWebhookSignature,
} from "@/lib/crypto";
import { ConflictError } from "@/lib/errors";
import { computeRetryDelaySeconds } from "@/modules/notifications/dispatcher";
import { truncateTelegramText } from "@/modules/notifications/telegram";
import { buildCsvDocument } from "@/modules/reports/csv";
import { assertValidSubscriptionTransition } from "@/modules/subscriptions/lifecycle";
import {
  addBillingDuration,
  calculateNextSubscriptionPeriod,
  diffCalendarDaysInTimezone,
} from "@/modules/subscriptions/renewal-policy";

describe("Phase 2 Renewal Policy, Lifecycle & Security Utilities", () => {
  it("clamps month-end billing dates and handles leap years deterministically", () => {
    // Non-leap year: Jan 31, 2027 + 1 month -> Feb 28, 2027
    const nonLeap = addBillingDuration({
      start: new Date("2027-01-31T10:00:00Z"),
      interval: "month",
      intervalCount: 1,
      anchorDay: 31,
    });
    expect(nonLeap.toISOString().slice(0, 10)).toBe("2027-02-28");

    // Leap year: Jan 31, 2028 + 1 month -> Feb 29, 2028
    const leap = addBillingDuration({
      start: new Date("2028-01-31T10:00:00Z"),
      interval: "month",
      intervalCount: 1,
      anchorDay: 31,
    });
    expect(leap.toISOString().slice(0, 10)).toBe("2028-02-29");

    // Restores anchor day on March
    const march = addBillingDuration({
      start: leap,
      interval: "month",
      intervalCount: 1,
      anchorDay: 31,
    });
    expect(march.toISOString().slice(0, 10)).toBe("2028-03-31");
  });

  it("distinguishes early renewal stacking, grace-period policies, and expired reactivation", () => {
    const end = new Date("2027-02-01T00:00:00Z");

    // Early renewal while active: stacks onto currentPeriodEnd
    const early = calculateNextSubscriptionPeriod({
      currentStatus: "active",
      currentPeriodEnd: end,
      paidAt: new Date("2027-01-25T00:00:00Z"),
      interval: "month",
      intervalCount: 1,
      gracePeriodDays: 3,
    });
    expect(early.appliedRule).toBe("early_or_on_time_stack");
    expect(early.startsAt.toISOString().slice(0, 10)).toBe("2027-02-01");

    // Grace-period renewal with default continuous anchor
    const graceCont = calculateNextSubscriptionPeriod({
      currentStatus: "past_due",
      currentPeriodEnd: end,
      paidAt: new Date("2027-02-03T00:00:00Z"),
      interval: "month",
      intervalCount: 1,
      gracePeriodDays: 3,
      lateRenewalAnchorPolicy: "previous_period_end",
    });
    expect(graceCont.appliedRule).toBe("grace_continuous_anchor");
    expect(graceCont.startsAt.toISOString().slice(0, 10)).toBe("2027-02-01");

    // Grace-period renewal with reset policy
    const graceReset = calculateNextSubscriptionPeriod({
      currentStatus: "past_due",
      currentPeriodEnd: end,
      paidAt: new Date("2027-02-03T00:00:00Z"),
      interval: "month",
      intervalCount: 1,
      gracePeriodDays: 3,
      lateRenewalAnchorPolicy: "payment_date",
    });
    expect(graceReset.appliedRule).toBe("grace_payment_date_reset");
    expect(graceReset.startsAt.toISOString().slice(0, 10)).toBe("2027-02-03");

    // Expired reactivation always restarts from payment date
    const reactivated = calculateNextSubscriptionPeriod({
      currentStatus: "expired",
      currentPeriodEnd: end,
      paidAt: new Date("2027-02-15T00:00:00Z"),
      interval: "month",
      intervalCount: 1,
      gracePeriodDays: 3,
    });
    expect(reactivated.appliedRule).toBe("expired_reactivation");
    expect(reactivated.startsAt.toISOString().slice(0, 10)).toBe("2027-02-15");
  });

  it("computes calendar day differences in IANA timezone", () => {
    // 2027-01-01T20:00:00Z is already 2027-01-02 02:00 in Asia/Dhaka (+06:00)
    const ref = new Date("2027-01-01T20:00:00Z");
    const target = new Date("2027-01-02T10:00:00Z");
    expect(diffCalendarDaysInTimezone(ref, target, "Asia/Dhaka")).toBe(0);
    expect(diffCalendarDaysInTimezone(ref, target, "UTC")).toBe(1);
  });

  it("validates 7-state lifecycle transitions strictly", () => {
    expect(() => assertValidSubscriptionTransition("active", "past_due")).not.toThrow();
    expect(() => assertValidSubscriptionTransition("past_due", "expired")).not.toThrow();
    expect(() => assertValidSubscriptionTransition("canceled", "active")).toThrow(
      ConflictError,
    );
    expect(() => assertValidSubscriptionTransition("draft", "paused")).toThrow(
      ConflictError,
    );
  });

  it("verifies Resend Svix webhook signatures and rejects tampered payloads", () => {
    const rawSecret = crypto.randomBytes(24).toString("base64");
    const secret = `whsec_${rawSecret}`;
    const rawBody = JSON.stringify({ type: "email.delivered", data: { email_id: "em_1" } });
    const svixId = "msg_123";
    const svixTimestamp = "1800000000";
    const sig = crypto
      .createHmac("sha256", Buffer.from(rawSecret, "base64"))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`, "utf8")
      .digest("base64");

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: 1800000010,
      }),
    ).toBe(true);

    expect(
      verifyResendWebhookSignature({
        rawBody: rawBody + " ",
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: 1800000010,
      }),
    ).toBe(false);

    expect(timingSafeSecretEqual("secret_a", "secret_a")).toBe(true);
    expect(timingSafeSecretEqual("secret_a", "secret_b")).toBe(false);
  });

  it("neutralizes CSV formula injection and enforces Telegram length limits and backoff", () => {
    const csv = buildCsvDocument(["Name", "Note"], [["=SUM(A1:A2)", "ok, \"hi\""]]);
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('"ok, ""hi"""');

    expect(truncateTelegramText("x".repeat(5000)).length).toBe(4096);
    expect(
      computeRetryDelaySeconds({
        attemptCount: 1,
        providerRetryAfterSeconds: 45,
        jitterRatio: 0,
      }),
    ).toBe(45);
  });
});
