"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import {
  cancelSubscriptionAction,
  initiateRenewalAction,
  pauseSubscriptionAction,
  resumeSubscriptionAction,
} from "@/modules/subscriptions/actions";

export function SubscriptionActionsClient({
  organizationId,
  subscriptionId,
  status,
  canPause,
  canResume,
  canCancel,
  canRenew,
}: {
  organizationId: string;
  subscriptionId: string;
  status: string;
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
  canRenew: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [reason, setReason] = useState("Customer requested cancellation");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);

  function run(fn: () => Promise<{ ok: boolean; error?: { message: string } }>, okTitle: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Action rejected",
          detail: res.error?.message,
        });
        return;
      }
      setFeedback({ tone: "success", title: okTitle });
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}

      <div className="flex flex-wrap items-center gap-2.5">
        {canRenew && ["active", "past_due", "expired"].includes(status) ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() =>
              run(
                () =>
                  initiateRenewalAction({
                    expectedOrganizationId: organizationId,
                    subscriptionId,
                  }),
                "Renewal event created in queue",
              )
            }
            className="btn-primary text-sm"
          >
            Initiate manual renewal
          </button>
        ) : null}

        {canPause && status === "active" ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() =>
              run(
                () =>
                  pauseSubscriptionAction({
                    expectedOrganizationId: organizationId,
                    subscriptionId,
                  }),
                "Subscription paused",
              )
            }
            className="btn-secondary text-sm"
          >
            Pause
          </button>
        ) : null}

        {canResume && status === "paused" ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() =>
              run(
                () =>
                  resumeSubscriptionAction({
                    expectedOrganizationId: organizationId,
                    subscriptionId,
                    extendByPausedDuration: true,
                  }),
                "Subscription resumed",
              )
            }
            className="btn-primary text-sm"
          >
            Resume (extend period)
          </button>
        ) : null}

        {canCancel && status !== "canceled" ? (
          <>
            <input
              aria-label="Cancellation reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="field-input max-w-xs text-xs"
            />
            <button
              type="button"
              disabled={isPending}
              onClick={() =>
                run(
                  () =>
                    cancelSubscriptionAction({
                      expectedOrganizationId: organizationId,
                      subscriptionId,
                      reason,
                    }),
                  "Subscription canceled",
                )
              }
              className="btn-danger text-xs"
            >
              Cancel now
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
