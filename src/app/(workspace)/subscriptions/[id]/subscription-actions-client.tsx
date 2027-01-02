"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  cancelSubscriptionAction,
  createRenewalSaleAction,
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
  currentPlanId,
  replacementPlans = [],
}: {
  organizationId: string;
  subscriptionId: string;
  status: string;
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
  canRenew: boolean;
  currentPlanId?: string;
  replacementPlans?: Array<{
    id: string;
    label: string;
    isSameProduct?: boolean;
    priceDisplay?: string;
    intervalLabel?: string;
  }>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selectedPlanId, setSelectedPlanId] = useState(currentPlanId ?? "");
  const selectedPlan = replacementPlans.find((p) => p.id === selectedPlanId);
  const sameProductPlans = replacementPlans.filter((p) => p.isSameProduct !== false);
  const otherProductPlans = replacementPlans.filter((p) => p.isSameProduct === false);
  const [reason, setReason] = useState("Customer requested cancellation");
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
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
          <>
            {replacementPlans.length > 0 ? (
              <select
                aria-label="Renewal plan"
                disabled={isPending}
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="field-input max-w-xs text-xs"
              >
                {otherProductPlans.length > 0 ? (
                  <>
                    <optgroup label="Same product plans">
                      {sameProductPlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Other products (switch plan)">
                      {otherProductPlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  replacementPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))
                )}
              </select>
            ) : null}
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                setFeedback(null);
                startTransition(async () => {
                  const res = await createRenewalSaleAction({
                    expectedOrganizationId: organizationId,
                    subscriptionId,
                    replacementPlanId:
                      selectedPlanId && selectedPlanId !== currentPlanId
                        ? selectedPlanId
                        : undefined,
                  });
                  if (!res.ok) {
                    setFeedback({
                      tone: "error",
                      title: "Renewal failed",
                      detail: res.error?.message,
                    });
                    return;
                  }
                  router.push(`/sales/${res.data.saleId}`);
                  router.refresh();
                });
              }}
              className="btn-primary text-sm"
            >
              {isPending
                ? "Creating renewal sale..."
                : status === "expired"
                  ? "Renew expired subscription"
                  : "Renew & record payment"}
            </button>
          </>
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
              onClick={() => setConfirmCancelOpen(true)}
              className="btn-danger text-xs"
            >
              {isPending ? "Canceling..." : "Cancel now"}
            </button>
          </>
        ) : null}
      </div>

      {canRenew && ["active", "past_due", "expired"].includes(status) ? (
        <div className="space-y-1 text-xs" style={{ color: "var(--text-muted)" }}>
          {selectedPlan && selectedPlan.id !== currentPlanId ? (
            <p className="m-0 font-medium" style={{ color: "var(--accent-blue)" }}>
              Switching renewal plan to: {selectedPlan.label}
              {selectedPlan.intervalLabel ? ` — ${selectedPlan.intervalLabel}` : ""}.
              Subscription updates only after full payment clears.
            </p>
          ) : null}
          <p className="m-0">
            {status === "expired"
              ? "Expired renewal creates a linked renewal sale and reactivates from the confirmed payment date. Historical periods remain unchanged."
              : status === "past_due"
                ? "Past-due renewal creates or opens the linked renewal sale and anchors the new period cleanly once paid in full."
                : "Early renewal creates or opens the linked renewal sale and extends from the current expiry date with zero lost days."}
          </p>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmCancelOpen}
        title="Cancel subscription immediately?"
        description={`This will permanently cancel this subscription with reason "${reason.trim() || "Customer requested cancellation"}". This action cannot be undone.`}
        confirmLabel="Cancel subscription"
        cancelLabel="Keep active"
        isDanger
        isPending={isPending}
        onConfirm={() => {
          setConfirmCancelOpen(false);
          run(
            () =>
              cancelSubscriptionAction({
                expectedOrganizationId: organizationId,
                subscriptionId,
                reason,
              }),
            "Subscription canceled",
          );
        }}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </div>
  );
}
