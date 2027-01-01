import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  customers,
  organization,
  plans,
  products,
  renewalEvents,
  subscriptionPeriods,
  subscriptions,
  type OrganizationRole,
  type SubscriptionStatus,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import { formatMoneyDisplay } from "@/modules/currency";
import { enqueueDomainEventNotifications } from "@/modules/notifications/enqueue";
import { assertRolePermission } from "@/modules/rbac/permissions";
import { assertValidSubscriptionTransition } from "./lifecycle";
import { diffCalendarDaysInTimezone } from "./renewal-policy";

export async function listSubscriptionsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  statusFilter?: string;
  expiringWithinDays?: number;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["read"] });
  const executor = params.executor ?? getDb();
  const now = new Date();

  const conditions = [eq(subscriptions.organizationId, params.organizationId)];
  if (params.statusFilter && params.statusFilter !== "all") {
    if (params.statusFilter === "expiring_soon") {
      const days = params.expiringWithinDays ?? 7;
      const cutoff = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      conditions.push(eq(subscriptions.status, "active"));
      conditions.push(gte(subscriptions.currentPeriodEnd, now));
      conditions.push(lte(subscriptions.currentPeriodEnd, cutoff));
    } else {
      conditions.push(eq(subscriptions.status, params.statusFilter));
    }
  }

  return executor
    .select({
      subscription: subscriptions,
      customerName: customers.displayName,
      customerCode: customers.customerCode,
      productName: products.name,
      upstreamProviderName: products.upstreamProviderName,
      planName: plans.name,
    })
    .from(subscriptions)
    .innerJoin(customers, eq(subscriptions.customerId, customers.id))
    .innerJoin(products, eq(subscriptions.productId, products.id))
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(and(...conditions))
    .orderBy(asc(subscriptions.currentPeriodEnd), desc(subscriptions.createdAt));
}

export async function getSubscriptionDetailForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  subscriptionId: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["read"] });
  const executor = params.executor ?? getDb();

  const [row] = await executor
    .select({
      subscription: subscriptions,
      customer: customers,
      product: products,
      plan: plans,
    })
    .from(subscriptions)
    .innerJoin(customers, eq(subscriptions.customerId, customers.id))
    .innerJoin(products, eq(subscriptions.productId, products.id))
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(
      and(
        eq(subscriptions.organizationId, params.organizationId),
        eq(subscriptions.id, params.subscriptionId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError("Subscription not found in this organization.");
  }

  const [periods, renewals] = await Promise.all([
    executor
      .select()
      .from(subscriptionPeriods)
      .where(
        and(
          eq(subscriptionPeriods.organizationId, params.organizationId),
          eq(subscriptionPeriods.subscriptionId, row.subscription.id),
        ),
      )
      .orderBy(desc(subscriptionPeriods.periodNumber)),
    executor
      .select()
      .from(renewalEvents)
      .where(
        and(
          eq(renewalEvents.organizationId, params.organizationId),
          eq(renewalEvents.subscriptionId, row.subscription.id),
        ),
      )
      .orderBy(desc(renewalEvents.targetPeriodNumber)),
  ]);

  return {
    ...row,
    periods,
    renewals,
  };
}

export async function pauseSubscription(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  subscriptionId: string;
  reason?: string;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["pause"] });
  return withTransaction(async (tx) => {
    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          eq(subscriptions.id, params.subscriptionId),
        ),
      )
      .limit(1);
    if (!sub) throw new NotFoundError("Subscription not found.");

    assertValidSubscriptionTransition(sub.status as SubscriptionStatus, "paused");
    const now = new Date();

    const [updated] = await tx
      .update(subscriptions)
      .set({ status: "paused", pausedAt: now, updatedAt: now })
      .where(eq(subscriptions.id, sub.id))
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "subscription.paused",
        entityType: "subscription",
        entityId: sub.id,
        correlationId: params.correlationId,
        metadata: { reason: params.reason ?? "Paused by operator" },
      },
      tx,
    );
    return updated!;
  });
}

export async function resumeSubscription(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  subscriptionId: string;
  extendByPausedDuration?: boolean;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["update"] });
  return withTransaction(async (tx) => {
    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          eq(subscriptions.id, params.subscriptionId),
        ),
      )
      .limit(1);
    if (!sub) throw new NotFoundError("Subscription not found.");

    assertValidSubscriptionTransition(sub.status as SubscriptionStatus, "active");
    const now = new Date();
    const pausedMs =
      params.extendByPausedDuration !== false && sub.pausedAt
        ? Math.max(0, now.getTime() - sub.pausedAt.getTime())
        : 0;

    const nextEnd = sub.currentPeriodEnd
      ? new Date(sub.currentPeriodEnd.getTime() + pausedMs)
      : null;
    const nextGraceEnd = nextEnd
      ? new Date(
          nextEnd.getTime() + sub.gracePeriodDays * 24 * 60 * 60 * 1000,
        )
      : null;

    const [updated] = await tx
      .update(subscriptions)
      .set({
        status: "active",
        pausedAt: null,
        currentPeriodEnd: nextEnd,
        graceEndsAt: nextGraceEnd,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, sub.id))
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "subscription.resumed",
        entityType: "subscription",
        entityId: sub.id,
        correlationId: params.correlationId,
        metadata: { extendedMs: pausedMs },
      },
      tx,
    );
    return updated!;
  });
}

export async function cancelSubscription(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  subscriptionId: string;
  reason: string;
  atPeriodEnd?: boolean;
}) {
  assertRolePermission(params.actorRole, { subscriptions: ["cancel"] });
  if (!params.reason.trim()) {
    throw new ValidationError("Provide a cancellation reason.");
  }

  return withTransaction(async (tx) => {
    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          eq(subscriptions.id, params.subscriptionId),
        ),
      )
      .limit(1);
    if (!sub) throw new NotFoundError("Subscription not found.");

    const now = new Date();
    if (params.atPeriodEnd && sub.status === "active") {
      const [updated] = await tx
        .update(subscriptions)
        .set({
          cancelAtPeriodEnd: true,
          cancelReason: params.reason.trim(),
          updatedAt: now,
        })
        .where(eq(subscriptions.id, sub.id))
        .returning();

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "subscription.cancel_scheduled",
          entityType: "subscription",
          entityId: sub.id,
          correlationId: params.correlationId,
          metadata: { reason: params.reason.trim() },
        },
        tx,
      );
      return updated!;
    }

    assertValidSubscriptionTransition(
      sub.status as SubscriptionStatus,
      "canceled",
    );

    const [updated] = await tx
      .update(subscriptions)
      .set({
        status: "canceled",
        canceledAt: now,
        cancelReason: params.reason.trim(),
        updatedAt: now,
      })
      .where(eq(subscriptions.id, sub.id))
      .returning();

    await tx
      .update(renewalEvents)
      .set({ status: "canceled" })
      .where(
        and(
          eq(renewalEvents.organizationId, params.organizationId),
          eq(renewalEvents.subscriptionId, sub.id),
          inArray(renewalEvents.status, [
            "pending_confirmation",
            "awaiting_payment",
          ]),
        ),
      );

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "subscription.canceled",
        entityType: "subscription",
        entityId: sub.id,
        correlationId: params.correlationId,
        metadata: { reason: params.reason.trim() },
      },
      tx,
    );
    return updated!;
  });
}

export async function initiateManualRenewal(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  subscriptionId: string;
  followUpNote?: string;
}) {
  assertRolePermission(params.actorRole, { renewals: ["initiate"] });

  try {
    return await withTransaction(async (tx) => {
      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.organizationId, params.organizationId),
            eq(subscriptions.id, params.subscriptionId),
          ),
        )
        .limit(1);
      if (!sub) throw new NotFoundError("Subscription not found.");

      if (!["active", "past_due", "expired"].includes(sub.status)) {
        throw new ConflictError(
          `Cannot initiate renewal for subscription in status '${sub.status}'.`,
        );
      }

      const targetPeriodNumber = sub.currentPeriodNumber + 1;
      const dueAt = sub.currentPeriodEnd ?? new Date();

      const [created] = await tx
        .insert(renewalEvents)
        .values({
          organizationId: params.organizationId,
          subscriptionId: sub.id,
          targetPeriodNumber,
          triggerSource: "manual",
          status: "awaiting_payment",
          expectedAmountMinor: sub.priceMinor,
          currency: sub.currency,
          dueAt,
          upstreamActionRequired: sub.upstreamActionRequired,
          followUpNote: params.followUpNote ?? null,
        })
        .returning();

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "renewal.initiated",
          entityType: "renewal_event",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: {
            subscriptionId: sub.id,
            targetPeriodNumber,
          },
        },
        tx,
      );
      return created!;
    });
  } catch (error) {
    const cause =
      error instanceof Error && "cause" in error && error.cause instanceof Error
        ? (error.cause as Error & { code?: string; constraint?: string })
        : null;
    const msg = `${error instanceof Error ? error.message : ""} ${cause?.message ?? ""}`;
    if (
      cause?.code === "23505" ||
      cause?.constraint === "renewal_events_sub_target_uq" ||
      msg.includes("renewal_events_sub_target_uq") ||
      msg.includes("duplicate key")
    ) {
      throw new ConflictError(
        "A renewal event already exists for the next billing period of this subscription.",
      );
    }
    throw error;
  }
}

export async function listRenewalQueueForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { renewals: ["read"] });
  const executor = params.executor ?? getDb();

  const [subs, events] = await Promise.all([
    executor
      .select({
        subscription: subscriptions,
        customerName: customers.displayName,
        productName: products.name,
        planName: plans.name,
      })
      .from(subscriptions)
      .innerJoin(customers, eq(subscriptions.customerId, customers.id))
      .innerJoin(products, eq(subscriptions.productId, products.id))
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          inArray(subscriptions.status, ["active", "past_due", "expired"]),
        ),
      )
      .orderBy(asc(subscriptions.currentPeriodEnd)),
    executor
      .select()
      .from(renewalEvents)
      .where(eq(renewalEvents.organizationId, params.organizationId))
      .orderBy(desc(renewalEvents.createdAt)),
  ]);

  const eventBySub = new Map<string, typeof renewalEvents.$inferSelect>();
  for (const ev of events) {
    if (!eventBySub.has(ev.subscriptionId)) {
      eventBySub.set(ev.subscriptionId, ev);
    }
  }

  return subs.map((row) => ({
    ...row,
    latestRenewalEvent: eventBySub.get(row.subscription.id) ?? null,
  }));
}

/**
 * Scheduler-independent expiry monitoring & automated renewal workflow job.
 * Safe to invoke repeatedly via Vercel Schedules, legacy Cron, or any HTTP timer.
 */
export async function runExpiryMonitorJob(params?: {
  now?: Date;
  correlationId?: string;
}) {
  const now = params?.now ?? new Date();
  const correlationId = params?.correlationId ?? "job_expiry_monitor";

  return withTransaction(async (tx) => {
    const orgs = await tx.select().from(organization);
    const summary = {
      organizationsScanned: orgs.length,
      movedToPastDue: 0,
      movedToExpired: 0,
      canceledAtPeriodEnd: 0,
      renewalEventsCreated: 0,
      notificationsEnqueued: 0,
    };

    for (const org of orgs) {
      const candidates = await tx
        .select({
          sub: subscriptions,
          productName: products.name,
          planName: plans.name,
        })
        .from(subscriptions)
        .innerJoin(products, eq(subscriptions.productId, products.id))
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(
          and(
            eq(subscriptions.organizationId, org.id),
            inArray(subscriptions.status, ["active", "past_due"]),
          ),
        );

      for (const row of candidates) {
        const sub = row.sub;
        if (!sub.currentPeriodEnd) continue;

        const daysUntilExpiry = diffCalendarDaysInTimezone(
          now,
          sub.currentPeriodEnd,
          org.timezone,
        );

        const baseVars = {
          productName: row.productName,
          planName: row.planName,
          expiryDate: sub.currentPeriodEnd.toISOString().slice(0, 10),
          renewalAmount: formatMoneyDisplay(sub.priceMinor, sub.currency),
          amountDue: formatMoneyDisplay(sub.priceMinor, sub.currency),
          dueDate: sub.currentPeriodEnd.toISOString().slice(0, 10),
        };

        // 1. Handle period end reached
        if (now.getTime() >= sub.currentPeriodEnd.getTime()) {
          if (sub.cancelAtPeriodEnd && sub.status === "active") {
            await tx
              .update(subscriptions)
              .set({ status: "canceled", canceledAt: now, updatedAt: now })
              .where(eq(subscriptions.id, sub.id));
            summary.canceledAtPeriodEnd += 1;
            continue;
          }

          const graceEnd = sub.graceEndsAt ?? sub.currentPeriodEnd;
          if (sub.status === "active" && sub.gracePeriodDays > 0 && now.getTime() < graceEnd.getTime()) {
            await tx
              .update(subscriptions)
              .set({ status: "past_due", updatedAt: now })
              .where(eq(subscriptions.id, sub.id));
            summary.movedToPastDue += 1;

            summary.notificationsEnqueued +=
              await enqueueDomainEventNotifications(
                {
                  organizationId: org.id,
                  organizationName: org.name,
                  customerId: sub.customerId,
                  subscriptionId: sub.id,
                  eventType: "payment_due",
                  bucketKey: `${sub.id}:p${sub.currentPeriodNumber}:past_due`,
                  variables: baseVars,
                },
                tx,
              );
          } else if (now.getTime() >= graceEnd.getTime()) {
            await tx
              .update(subscriptions)
              .set({ status: "expired", updatedAt: now })
              .where(eq(subscriptions.id, sub.id));

            await tx
              .update(renewalEvents)
              .set({ status: "lapsed" })
              .where(
                and(
                  eq(renewalEvents.organizationId, org.id),
                  eq(renewalEvents.subscriptionId, sub.id),
                  inArray(renewalEvents.status, [
                    "pending_confirmation",
                    "awaiting_payment",
                  ]),
                ),
              );

            summary.movedToExpired += 1;

            summary.notificationsEnqueued +=
              await enqueueDomainEventNotifications(
                {
                  organizationId: org.id,
                  organizationName: org.name,
                  customerId: sub.customerId,
                  subscriptionId: sub.id,
                  eventType: "post_expiry",
                  bucketKey: `${sub.id}:p${sub.currentPeriodNumber}:expired`,
                  variables: baseVars,
                },
                tx,
              );
          }
          continue;
        }

        if (sub.cancelAtPeriodEnd) continue;

        // 2. Reminder events by calendar day in org timezone
        const reminderEvent =
          daysUntilExpiry === 7
            ? "expiry_7d"
            : daysUntilExpiry === 3
              ? "expiry_3d"
              : daysUntilExpiry === 1
                ? "expiry_1d"
                : daysUntilExpiry === 0
                  ? "expiry_today"
                  : null;

        if (reminderEvent) {
          summary.notificationsEnqueued +=
            await enqueueDomainEventNotifications(
              {
                organizationId: org.id,
                organizationName: org.name,
                customerId: sub.customerId,
                subscriptionId: sub.id,
                eventType: reminderEvent,
                bucketKey: `${sub.id}:p${sub.currentPeriodNumber}:${reminderEvent}`,
                variables: baseVars,
              },
              tx,
            );
        }

        // 3. Automated renewal workflow opens renewal_event inside 7-day window
        if (
          sub.renewalMode === "automated_workflow" &&
          daysUntilExpiry <= 7 &&
          daysUntilExpiry >= 0
        ) {
          const inserted = await tx
            .insert(renewalEvents)
            .values({
              organizationId: org.id,
              subscriptionId: sub.id,
              targetPeriodNumber: sub.currentPeriodNumber + 1,
              triggerSource: "automated_workflow",
              status: "awaiting_payment",
              expectedAmountMinor: sub.priceMinor,
              currency: sub.currency,
              dueAt: sub.currentPeriodEnd,
              upstreamActionRequired: sub.upstreamActionRequired,
            })
            .onConflictDoNothing()
            .returning({ id: renewalEvents.id });
          if (inserted.length > 0) {
            summary.renewalEventsCreated += 1;
          }
        }
      }

      if (
        summary.movedToPastDue > 0 ||
        summary.movedToExpired > 0 ||
        summary.renewalEventsCreated > 0
      ) {
        await recordActivity(
          {
            organizationId: org.id,
            actorUserId: null,
            action: "renewal.expiry_monitor_ran",
            entityType: "organization",
            entityId: org.id,
            correlationId,
            metadata: {
              movedToPastDue: summary.movedToPastDue,
              movedToExpired: summary.movedToExpired,
              renewalEventsCreated: summary.renewalEventsCreated,
              notificationsEnqueued: summary.notificationsEnqueued,
            },
          },
          tx,
        );
      }
    }

    return summary;
  });
}
