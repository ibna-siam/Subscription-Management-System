"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { PAYMENT_METHODS } from "@/db/schema";
import { recordPaymentAction } from "@/modules/sales/actions";

export function SalePaymentForm({
  organizationId,
  saleId,
  saleCurrency,
  remainingMajor,
  financialAccounts = [],
}: {
  organizationId: string;
  saleId: string;
  saleCurrency: string;
  remainingMajor: string;
  financialAccounts?: Array<{ id: string; label: string }>;
}) {
  const router = useRouter();
  const amtId = useId();
  const methodId = useId();
  const accId = useId();
  const refId = useId();
  const dateId = useId();

  const [amountMajor, setAmountMajor] = useState(remainingMajor);
  const [paymentMethod, setPaymentMethod] =
    useState<(typeof PAYMENT_METHODS)[number]>("bank_transfer");
  const [financialAccountId, setFinancialAccountId] = useState(
    financialAccounts[0]?.id ?? "",
  );
  const [paymentReference, setPaymentReference] = useState("");
  const [paidAt, setPaidAt] = useState(() =>
    new Date().toISOString().slice(0, 16),
  );
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const res = await recordPaymentAction({
        expectedOrganizationId: organizationId,
        saleId,
        financialAccountId: financialAccountId || undefined,
        amountMajor,
        currency: saleCurrency,
        paymentMethod,
        paymentReference: paymentReference || undefined,
        paidAt: new Date(paidAt).toISOString(),
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Payment rejected",
          detail: res.error.message,
        });
        return;
      }

      setPaymentReference("");
      setFeedback({
        tone: "success",
        title: `Payment recorded (sale status: ${res.data.saleStatus})`,
      });
      router.refresh();
    });
  }

  return (
    <section
      className="space-y-3 rounded-lg p-5"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <h2 className="m-0 text-base font-semibold">Record payment</h2>
      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}
      <form
        onSubmit={handleSubmit}
        className="grid gap-4 sm:grid-cols-12 sm:items-end"
      >
        <div className="flex flex-col gap-1 sm:col-span-3">
          <label htmlFor={amtId} className="text-xs font-medium">
            Amount ({saleCurrency})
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
        <div className="flex flex-col gap-1 sm:col-span-3">
          <label htmlFor={methodId} className="text-xs font-medium">
            Method
          </label>
          <select
            id={methodId}
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(
                e.target.value as (typeof PAYMENT_METHODS)[number],
              )
            }
            className="field-input"
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-3">
          <label htmlFor={accId} className="text-xs font-medium">
            Deposit account
          </label>
          <select
            id={accId}
            value={financialAccountId}
            onChange={(e) => setFinancialAccountId(e.target.value)}
            className="field-input text-xs"
          >
            <option value="">No account selected</option>
            {financialAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={refId} className="text-xs font-medium">
            Reference #
          </label>
          <input
            id={refId}
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            className="field-input font-mono text-xs"
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={dateId} className="text-xs font-medium">
            Paid at
          </label>
          <input
            id={dateId}
            type="datetime-local"
            required
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
            className="field-input tabular-nums text-xs"
          />
        </div>
        <div className="sm:col-span-2">
          <button type="submit" disabled={isPending} className="btn-primary w-full text-sm">
            {isPending ? "Saving..." : "Record"}
          </button>
        </div>
      </form>
    </section>
  );
}
