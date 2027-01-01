"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { recordRefundAction } from "@/modules/sales/actions";

export function RecordRefundForm({
  organizationId,
  refundablePayments,
}: {
  organizationId: string;
  refundablePayments: Array<{
    id: string;
    label: string;
    currency: string;
    maxMajor: string;
  }>;
}) {
  const router = useRouter();
  const payId = useId();
  const amtId = useId();
  const reasonId = useId();
  const refId = useId();

  const [paymentId, setPaymentId] = useState(refundablePayments[0]?.id ?? "");
  const [amountMajor, setAmountMajor] = useState(
    refundablePayments[0]?.maxMajor ?? "",
  );
  const [reason, setReason] = useState("");
  const [refundReference, setRefundReference] = useState("");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  if (refundablePayments.length === 0) return null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await recordRefundAction({
        expectedOrganizationId: organizationId,
        paymentId,
        amountMajor,
        reason,
        refundReference: refundReference || undefined,
        refundedAt: new Date().toISOString(),
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Refund rejected",
          detail: res.error.message,
        });
        return;
      }
      setReason("");
      setRefundReference("");
      setFeedback({ tone: "success", title: "Refund recorded" });
      router.refresh();
    });
  }

  return (
    <section
      className="space-y-4 rounded-lg p-5"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <h2 className="m-0 text-base font-semibold">Issue refund</h2>
      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}
      <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-12 sm:items-end">
        <div className="flex flex-col gap-1 sm:col-span-4">
          <label htmlFor={payId} className="text-xs font-medium">
            Original payment
          </label>
          <select
            id={payId}
            value={paymentId}
            onChange={(e) => {
              const id = e.target.value;
              setPaymentId(id);
              const found = refundablePayments.find((p) => p.id === id);
              if (found) setAmountMajor(found.maxMajor);
            }}
            className="field-input"
          >
            {refundablePayments.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={amtId} className="text-xs font-medium">
            Refund amount
          </label>
          <input
            id={amtId}
            required
            inputMode="decimal"
            value={amountMajor}
            onChange={(e) => setAmountMajor(e.target.value)}
            className="field-input font-mono tabular-nums"
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={refId} className="text-xs font-medium">
            Reference
          </label>
          <input
            id={refId}
            value={refundReference}
            onChange={(e) => setRefundReference(e.target.value)}
            className="field-input font-mono text-xs"
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={reasonId} className="text-xs font-medium">
            Reason
          </label>
          <input
            id={reasonId}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="field-input"
          />
        </div>
        <div className="sm:col-span-2">
          <button type="submit" disabled={isPending} className="btn-primary w-full text-sm">
            {isPending ? "Saving..." : "Issue refund"}
          </button>
        </div>
      </form>
    </section>
  );
}
