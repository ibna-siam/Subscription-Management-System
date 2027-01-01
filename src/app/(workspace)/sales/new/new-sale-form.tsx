"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import type { CurrencyMetadata } from "@/modules/currency";
import { createSaleAction } from "@/modules/sales/actions";

export function NewSaleForm({
  organizationId,
  baseCurrency,
  customers,
  plans,
  currencies,
}: {
  organizationId: string;
  baseCurrency: string;
  customers: Array<{ id: string; label: string }>;
  plans: Array<{
    id: string;
    label: string;
    currency: string;
    priceMajor: string;
  }>;
  currencies: CurrencyMetadata[];
}) {
  const router = useRouter();
  const custId = useId();
  const currId = useId();
  const planIdEl = useId();
  const qtyId = useId();
  const fxId = useId();
  const discountId = useId();
  const notesId = useId();

  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [currency, setCurrency] = useState(plans[0]?.currency ?? baseCurrency);
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [discountMajor, setDiscountMajor] = useState("");
  const [manualExchangeRate, setManualExchangeRate] = useState("");
  const [notes, setNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createSaleAction({
        expectedOrganizationId: organizationId,
        customerId,
        currency,
        manualExchangeRate: manualExchangeRate || undefined,
        notes: notes || undefined,
        items: [
          {
            planId,
            quantity,
            discountMajor: discountMajor || undefined,
            createSubscription: true,
          },
        ],
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      router.push(`/sales/${res.data.id}`);
      router.refresh();
    });
  }

  if (customers.length === 0 || plans.length === 0) {
    return (
      <AlertBanner tone="info" title="Prerequisites needed">
        Create at least one active customer and one active subscription plan
        before creating a sale.
      </AlertBanner>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5 rounded-lg p-5 sm:p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "var(--surface-shadow)",
      }}
    >
      {errorMsg ? (
        <AlertBanner tone="error" title="Could not create sale">
          {errorMsg}
        </AlertBanner>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={custId} className="text-sm font-medium">
            Customer<span aria-hidden="true"> *</span>
          </label>
          <select
            id={custId}
            required
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="field-input"
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={currId} className="text-sm font-medium">
            Transaction currency
          </label>
          <select
            id={currId}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="field-input"
          >
            {currencies.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} ({c.symbol})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={planIdEl} className="text-sm font-medium">
            Product & plan<span aria-hidden="true"> *</span>
          </label>
          <select
            id={planIdEl}
            required
            value={planId}
            onChange={(e) => {
              const next = e.target.value;
              setPlanId(next);
              const found = plans.find((p) => p.id === next);
              if (found) setCurrency(found.currency);
            }}
            className="field-input"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} — {p.priceMajor} {p.currency}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={qtyId} className="text-sm font-medium">
            Quantity
          </label>
          <input
            id={qtyId}
            type="number"
            min={1}
            max={1000}
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value) || 1)}
            className="field-input tabular-nums"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={discountId} className="text-sm font-medium">
            Discount (in {currency})
          </label>
          <input
            id={discountId}
            inputMode="decimal"
            value={discountMajor}
            onChange={(e) => setDiscountMajor(e.target.value)}
            placeholder="0.00"
            className="field-input font-mono tabular-nums"
          />
        </div>

        {currency !== baseCurrency ? (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor={fxId} className="text-sm font-medium">
              Override FX rate (optional: 1 {currency} = ? {baseCurrency})
            </label>
            <input
              id={fxId}
              inputMode="decimal"
              value={manualExchangeRate}
              onChange={(e) => setManualExchangeRate(e.target.value)}
              placeholder="Leave blank to use latest Exchange Rate Ledger entry"
              className="field-input font-mono tabular-nums"
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={notesId} className="text-sm font-medium">
            Notes
          </label>
          <input
            id={notesId}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="field-input"
          />
        </div>
      </div>

      <div className="flex justify-end gap-3">
        <button type="submit" disabled={isPending} className="btn-primary">
          {isPending ? "Posting sale..." : "Post sale"}
        </button>
      </div>
    </form>
  );
}
