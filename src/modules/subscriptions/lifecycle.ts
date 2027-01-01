import type { SubscriptionStatus } from "@/db/schema";
import { ConflictError } from "@/lib/errors";

/**
 * Canonical 7-state subscription lifecycle transition map.
 * Note: "Expiring Soon" is a dynamic query over `status = 'active'` and is never stored.
 */
export const ALLOWED_SUBSCRIPTION_TRANSITIONS: Readonly<
  Record<SubscriptionStatus, ReadonlyArray<SubscriptionStatus>>
> = {
  draft: ["pending_payment", "active", "canceled"],
  pending_payment: ["active", "expired", "canceled"],
  active: ["active", "past_due", "expired", "paused", "canceled"],
  past_due: ["active", "expired", "canceled"],
  expired: ["active", "canceled"],
  paused: ["active", "canceled"],
  canceled: [],
};

export function canTransitionSubscriptionStatus(
  from: SubscriptionStatus,
  to: SubscriptionStatus,
): boolean {
  return ALLOWED_SUBSCRIPTION_TRANSITIONS[from].includes(to);
}

export function assertValidSubscriptionTransition(
  from: SubscriptionStatus,
  to: SubscriptionStatus,
): void {
  if (!canTransitionSubscriptionStatus(from, to)) {
    throw new ConflictError(
      `Invalid subscription state transition from '${from}' to '${to}'.`,
    );
  }
}

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  draft: "Draft",
  pending_payment: "Pending payment",
  active: "Active",
  past_due: "Past due",
  expired: "Expired",
  paused: "Paused",
  canceled: "Canceled",
};
