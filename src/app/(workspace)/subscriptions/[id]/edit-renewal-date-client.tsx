"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { updateSubscriptionRenewalDateAction } from "@/modules/subscriptions/actions";

function newIdemKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `rdate_${crypto.randomUUID()}`;
  }
  return `rdate_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function EditRenewalDateClient({
  organizationId,
  subscriptionId,
  currentPeriodStart,
  currentPeriodEnd,
  status,
  canEdit,
  migrationPending,
}: {
  organizationId: string;
  subscriptionId: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  status: string;
  canEdit: boolean;
  migrationPending: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [openForm, setOpenForm] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [newDate, setNewDate] = useState(currentPeriodEnd ?? "");
  const [reason, setReason] = useState("");
  const [idemKey, setIdemKey] = useState(newIdemKey);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);

  const isEditableStatus = ["active", "past_due", "paused"].includes(status);
  if (!canEdit || !currentPeriodEnd || !isEditableStatus) {
    return null;
  }

  function handleRequestConfirm(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!newDate) {
      setFeedback({ tone: "error", title: "Select a new renewal date." });
      return;
    }
    if (newDate === currentPeriodEnd) {
      setFeedback({
        tone: "error",
        title: "New renewal date must differ from the current renewal date.",
      });
      return;
    }
    if (currentPeriodStart && newDate <= currentPeriodStart) {
      setFeedback({
        tone: "error",
        title: "New renewal date must be later than the current period start date.",
      });
      return;
    }
    if (reason.trim().length < 3) {
      setFeedback({
        tone: "error",
        title: "Provide a clear reason for changing the renewal date.",
      });
      return;
    }

    setConfirmOpen(true);
  }

  function handleConfirmSave() {
    setConfirmOpen(false);
    startTransition(async () => {
      const res = await updateSubscriptionRenewalDateAction({
        expectedOrganizationId: organizationId,
        subscriptionId,
        newRenewalDate: newDate,
        expectedCurrentPeriodEnd: currentPeriodEnd ?? undefined,
        reason: reason.trim(),
        idempotencyKey: idemKey,
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Renewal date update failed",
          detail: res.error.message,
        });
        return;
      }

      setIdemKey(newIdemKey());
      setOpenForm(false);
      setReason("");
      setFeedback({
        tone: "success",
        title: `Renewal date updated to ${res.data.newRenewalDate}`,
        detail: `Reconciled ${res.data.reconciledRenewalEvents} pending renewal event(s) and skipped ${res.data.supersededReminders} stale reminder(s). No sale, payment, or immediate notification was created.`,
      });
      router.refresh();
    });
  }

  return (
    <section className="space-y-3">
      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}

      {migrationPending ? (
        <AlertBanner
          tone="warning"
          title="Migration required for renewal date editing"
        >
          Apply <code>drizzle/0006_clean_green_goblin.sql</code> and{" "}
          <code>drizzle/manual/0006_phase16_rls.sql</code> to enable audited
          renewal date adjustments.
        </AlertBanner>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setNewDate(currentPeriodEnd);
              setReason("");
              setFeedback(null);
              setOpenForm((v) => !v);
            }}
            className="btn-secondary text-sm"
          >
            {openForm ? "Close Date Editor" : "Edit Renewal Date"}
          </button>
        </div>
      )}

      {openForm && !migrationPending ? (
        <form
          onSubmit={handleRequestConfirm}
          className="surface-card space-y-4 p-5"
        >
          <div>
            <h2 className="m-0 text-base font-semibold">Edit Renewal Date</h2>
            <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
              Changes only the upcoming renewal scheduling date. Original sale
              date, product, plan, price, customer, and completed historical
              periods remain unchanged.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Current renewal date (UTC)
              <input
                type="date"
                disabled
                readOnly
                value={currentPeriodEnd}
                className="field-input font-mono text-sm opacity-80"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              New renewal date (UTC) *
              <input
                type="date"
                required
                disabled={isPending}
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="field-input font-mono text-sm"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Reason for change *
            <textarea
              rows={2}
              required
              minLength={3}
              disabled={isPending}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Extended 5 days due to upstream service outage"
              className="field-input text-sm"
            />
          </label>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setOpenForm(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="btn-primary text-xs"
            >
              Review &amp; Save Date
            </button>
          </div>
        </form>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm renewal date change"
        description={`Change renewal date from ${currentPeriodEnd} to ${newDate}? Reason: "${reason.trim()}". No sale, payment, or immediate notification will be created, and pending reminders for the old date will be superseded.`}
        confirmLabel="Confirm Date Change"
        cancelLabel="Cancel"
        isPending={isPending}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
