import type { BillingInterval, SubscriptionStatus } from "@/db/schema";

/**
 * Configurable Grace-Period Renewal Anchor Policy:
 * - `previous_period_end` (recommended default): preserves billing continuity with no free gap.
 * - `payment_date`: restarts the clock from when payment cleared / access resumed.
 */
export type LateRenewalAnchorPolicy = "previous_period_end" | "payment_date";

export const DEFAULT_LATE_RENEWAL_ANCHOR_POLICY: LateRenewalAnchorPolicy =
  "previous_period_end";

export function daysInUtcMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

/**
 * Adds a billing duration to a UTC timestamp with deterministic month-end clamping
 * and leap-year handling (e.g. Jan 31 + 1 month -> Feb 28 / Feb 29).
 */
export function addBillingDuration(params: {
  start: Date;
  interval: BillingInterval;
  intervalCount: number;
  anchorDay?: number | null;
}): Date {
  const { start, interval, intervalCount } = params;
  if (intervalCount < 1 || !Number.isInteger(intervalCount)) {
    throw new Error("intervalCount must be a positive integer.");
  }

  if (interval === "day") {
    return new Date(start.getTime() + intervalCount * 24 * 60 * 60 * 1000);
  }
  if (interval === "week") {
    return new Date(start.getTime() + intervalCount * 7 * 24 * 60 * 60 * 1000);
  }

  const y = start.getUTCFullYear();
  const m = start.getUTCMonth();
  const targetDayBase = params.anchorDay ?? start.getUTCDate();
  const hours = start.getUTCHours();
  const minutes = start.getUTCMinutes();
  const seconds = start.getUTCSeconds();
  const ms = start.getUTCMilliseconds();

  if (interval === "month") {
    const totalMonths = m + intervalCount;
    const targetYear = y + Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const maxDay = daysInUtcMonth(targetYear, targetMonth);
    const clampedDay = Math.min(targetDayBase, maxDay);
    return new Date(
      Date.UTC(targetYear, targetMonth, clampedDay, hours, minutes, seconds, ms),
    );
  }

  // year
  const targetYear = y + intervalCount;
  const maxDay = daysInUtcMonth(targetYear, m);
  const clampedDay = Math.min(targetDayBase, maxDay);
  return new Date(
    Date.UTC(targetYear, m, clampedDay, hours, minutes, seconds, ms),
  );
}

/**
 * Pure renewal date calculator separating:
 * - On-time / early renewal (`active`): stacks onto `currentPeriodEnd` (zero lost days).
 * - Late renewal inside grace period (`past_due`): respects explicit policy boundary.
 * - Reactivation after grace period (`expired`) or initial activation: starts at `paidAt`.
 */
export function calculateNextSubscriptionPeriod(params: {
  currentStatus: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  paidAt: Date;
  interval: BillingInterval;
  intervalCount: number;
  gracePeriodDays: number;
  billingAnchorDay?: number | null;
  lateRenewalAnchorPolicy?: LateRenewalAnchorPolicy;
}): {
  startsAt: Date;
  endsAt: Date;
  graceEndsAt: Date;
  anchorDay: number;
  appliedRule:
    | "initial_activation"
    | "early_or_on_time_stack"
    | "grace_continuous_anchor"
    | "grace_payment_date_reset"
    | "expired_reactivation";
} {
  const policy =
    params.lateRenewalAnchorPolicy ?? DEFAULT_LATE_RENEWAL_ANCHOR_POLICY;

  let startsAt: Date;
  let appliedRule:
    | "initial_activation"
    | "early_or_on_time_stack"
    | "grace_continuous_anchor"
    | "grace_payment_date_reset"
    | "expired_reactivation";

  if (
    params.currentStatus === "active" &&
    params.currentPeriodEnd &&
    params.currentPeriodEnd.getTime() >= params.paidAt.getTime()
  ) {
    startsAt = new Date(params.currentPeriodEnd.getTime());
    appliedRule = "early_or_on_time_stack";
  } else if (
    params.currentStatus === "past_due" &&
    params.currentPeriodEnd
  ) {
    if (policy === "previous_period_end") {
      startsAt = new Date(params.currentPeriodEnd.getTime());
      appliedRule = "grace_continuous_anchor";
    } else {
      startsAt = new Date(params.paidAt.getTime());
      appliedRule = "grace_payment_date_reset";
    }
  } else if (params.currentStatus === "expired") {
    startsAt = new Date(params.paidAt.getTime());
    appliedRule = "expired_reactivation";
  } else {
    startsAt = new Date(params.paidAt.getTime());
    appliedRule = "initial_activation";
  }

  const anchorDay =
    appliedRule === "expired_reactivation" ||
    appliedRule === "grace_payment_date_reset" ||
    appliedRule === "initial_activation"
      ? startsAt.getUTCDate()
      : (params.billingAnchorDay ?? startsAt.getUTCDate());
  const endsAt = addBillingDuration({
    start: startsAt,
    interval: params.interval,
    intervalCount: params.intervalCount,
    anchorDay,
  });

  const graceEndsAt = new Date(
    endsAt.getTime() + Math.max(0, params.gracePeriodDays) * 24 * 60 * 60 * 1000,
  );

  return {
    startsAt,
    endsAt,
    graceEndsAt,
    anchorDay,
    appliedRule,
  };
}

/**
 * Formats a UTC instant to YYYY-MM-DD in the given IANA timezone for accurate day-boundary checks.
 */
export function getDateKeyInTimezone(date: Date, timezone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Whole calendar-day delta (target - reference) in the organization's IANA timezone.
 */
export function diffCalendarDaysInTimezone(
  referenceDate: Date,
  targetDate: Date,
  timezone: string,
): number {
  const refKey = getDateKeyInTimezone(referenceDate, timezone);
  const tgtKey = getDateKeyInTimezone(targetDate, timezone);
  const refMs = Date.parse(`${refKey}T00:00:00Z`);
  const tgtMs = Date.parse(`${tgtKey}T00:00:00Z`);
  return Math.round((tgtMs - refMs) / (24 * 60 * 60 * 1000));
}
