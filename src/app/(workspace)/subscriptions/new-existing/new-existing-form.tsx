"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useMemo, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import type { CurrencyMetadata } from "@/modules/currency";
import { addExistingSubscriptionAction } from "@/modules/subscriptions/actions";

interface ProductOpt {
  id: string;
  name: string;
  sku: string;
}

interface PlanOpt {
  id: string;
  productId: string;
  name: string;
  currency: string;
  priceMajor: string;
  durationLabel: string;
}

interface DigitalAccountOpt {
  id: string;
  productId: string;
  label: string;
}

interface FinancialAccountOpt {
  id: string;
  name: string;
  accountType: string;
  currency: string;
}

type PaymentStatus = "paid" | "partially_paid" | "due";
type SubStatus =
  | "active"
  | "pending_payment"
  | "past_due"
  | "expired"
  | "paused"
  | "canceled";

function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `hist_${crypto.randomUUID()}`;
  }
  return `hist_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function NewExistingSubscriptionForm({
  organizationId,
  baseCurrency,
  customers,
  products,
  plans,
  digitalAccounts,
  currencies,
  financialAccounts,
  canAllocateResources,
}: {
  organizationId: string;
  baseCurrency: string;
  customers: Array<{ id: string; label: string }>;
  products: ProductOpt[];
  plans: PlanOpt[];
  digitalAccounts: DigitalAccountOpt[];
  currencies: CurrencyMetadata[];
  financialAccounts: FinancialAccountOpt[];
  canAllocateResources: boolean;
}) {
  const router = useRouter();
  const idPrefix = useId();
  const [isPending, startTransition] = useTransition();
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [productId, setProductId] = useState(products[0]?.id ?? "");

  const plansForProduct = useMemo(
    () => plans.filter((p) => p.productId === productId),
    [plans, productId],
  );
  const accountsForProduct = useMemo(
    () => digitalAccounts.filter((a) => a.productId === productId),
    [digitalAccounts, productId],
  );

  const [planId, setPlanId] = useState(plansForProduct[0]?.id ?? "");
  const activePlan = useMemo(
    () => plansForProduct.find((p) => p.id === planId) ?? plansForProduct[0] ?? null,
    [plansForProduct, planId],
  );

  const [digitalAccountId, setDigitalAccountId] = useState("");
  const [seatLabel, setSeatLabel] = useState("");

  const [originalSaleDate, setOriginalSaleDate] = useState("");
  const [sellingPriceMajor, setSellingPriceMajor] = useState(
    activePlan?.priceMajor ?? "",
  );
  const [currency, setCurrency] = useState(activePlan?.currency ?? baseCurrency);
  const [manualExchangeRate, setManualExchangeRate] = useState("");

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("paid");
  const [initialPaymentAmountMajor, setInitialPaymentAmountMajor] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<string>("bank_transfer");
  const [financialAccountId, setFinancialAccountId] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [notes, setNotes] = useState("");

  const matchingFinancialAccounts = useMemo(
    () => financialAccounts.filter((fa) => fa.currency === currency),
    [financialAccounts, currency],
  );

  const [periodStartDate, setPeriodStartDate] = useState("");
  const [renewalDate, setRenewalDate] = useState("");
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubStatus>("active");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function handleProductChange(nextProductId: string) {
    setProductId(nextProductId);
    setDigitalAccountId("");
    const firstPlan = plans.find((p) => p.productId === nextProductId);
    if (firstPlan) {
      setPlanId(firstPlan.id);
      setSellingPriceMajor(firstPlan.priceMajor);
      setCurrency(firstPlan.currency);
    } else {
      setPlanId("");
    }
  }

  function handlePlanChange(nextPlanId: string) {
    setPlanId(nextPlanId);
    const matched = plans.find((p) => p.id === nextPlanId);
    if (matched) {
      setSellingPriceMajor(matched.priceMajor);
      setCurrency(matched.currency);
    }
  }

  function handlePaymentStatusChange(next: PaymentStatus) {
    setPaymentStatus(next);
    if (next !== "paid" && subscriptionStatus === "active") {
      setSubscriptionStatus("pending_payment");
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!customerId || !productId || !activePlan?.id) {
      setErrorMsg("Select a customer, product, and plan.");
      return;
    }
    if (!originalSaleDate || !periodStartDate || !renewalDate) {
      setErrorMsg(
        "Original sale date, current period start date, and renewal date are all required.",
      );
      return;
    }
    if (renewalDate <= periodStartDate) {
      setErrorMsg(
        "Current renewal date must be strictly later than the current period start date.",
      );
      return;
    }
    if (paymentStatus !== "paid" && subscriptionStatus === "active") {
      setErrorMsg(
        "Unpaid or partially paid subscriptions cannot be marked Active. Select 'Pending payment', 'Past due', 'Expired', or 'Canceled'.",
      );
      return;
    }

    startTransition(async () => {
      const res = await addExistingSubscriptionAction({
        expectedOrganizationId: organizationId,
        customerId,
        productId,
        planId: activePlan.id,
        digitalAccountId: digitalAccountId || undefined,
        seatLabel: seatLabel || undefined,
        originalSaleDate,
        sellingPriceMajor,
        currency,
        manualExchangeRate:
          currency !== baseCurrency ? manualExchangeRate.trim() || undefined : undefined,
        paymentStatus,
        initialPaymentAmountMajor:
          paymentStatus === "partially_paid"
            ? initialPaymentAmountMajor
            : paymentStatus === "paid"
              ? sellingPriceMajor
              : "0",
        paymentMethod: paymentStatus === "due" ? undefined : paymentMethod,
        financialAccountId:
          paymentStatus === "due" ? undefined : financialAccountId || undefined,
        paymentReference:
          paymentStatus === "due" ? undefined : paymentReference.trim() || undefined,
        periodStartDate,
        renewalDate,
        subscriptionStatus,
        idempotencyKey,
        notes: notes || undefined,
      });

      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }

      setIdempotencyKey(newIdempotencyKey());
      router.push(`/subscriptions/${res.data.subscriptionId}`);
      router.refresh();
    });
  }

  if (customers.length === 0 || products.length === 0 || plans.length === 0) {
    return (
      <AlertBanner tone="warning" title="Prerequisites missing">
        Create at least one active{" "}
        <Link href="/customers" className="underline">
          customer
        </Link>
        ,{" "}
        <Link href="/products" className="underline">
          product
        </Link>
        , and{" "}
        <Link href="/plans" className="underline">
          plan
        </Link>{" "}
        before onboarding an existing subscription.
      </AlertBanner>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {errorMsg ? (
        <AlertBanner tone="error" title="Could not add existing subscription">
          {errorMsg}
        </AlertBanner>
      ) : null}

      {/* Section 1: Customer & Product */}
      <section className="surface-card space-y-4 p-5 sm:p-6">
        <h2 className="m-0 text-base font-semibold">1. Customer &amp; Product</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
            Customer *
            <select
              required
              disabled={isPending}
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
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Product *
            <select
              required
              disabled={isPending}
              value={productId}
              onChange={(e) => handleProductChange(e.target.value)}
              className="field-input"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Plan *
            <select
              required
              disabled={isPending || plansForProduct.length === 0}
              value={activePlan?.id ?? ""}
              onChange={(e) => handlePlanChange(e.target.value)}
              className="field-input"
            >
              {plansForProduct.length === 0 ? (
                <option value="">No active plans for this product</option>
              ) : (
                plansForProduct.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.durationLabel} — {p.priceMajor} {p.currency})
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        {canAllocateResources && accountsForProduct.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Digital account (optional)
              <select
                disabled={isPending || subscriptionStatus === "canceled"}
                value={digitalAccountId}
                onChange={(e) => setDigitalAccountId(e.target.value)}
                className="field-input"
              >
                <option value="">Do not allocate now</option>
                {accountsForProduct.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Seat / profile label (optional)
              <input
                disabled={isPending || !digitalAccountId}
                value={seatLabel}
                onChange={(e) => setSeatLabel(e.target.value)}
                placeholder="e.g. Profile 2"
                className="field-input"
              />
            </label>
          </div>
        ) : null}
      </section>

      {/* Section 2: Historical Sale Information */}
      <section className="surface-card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="m-0 text-base font-semibold">
            2. Historical Sale Information
          </h2>
          <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            Select a receiving account to post received payment directly into
            that account ledger. Leave unallocated for pre-system history only.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Original sale date *
            <input
              id={`${idPrefix}-orig-sale-date`}
              type="date"
              required
              disabled={isPending}
              value={originalSaleDate}
              onChange={(e) => setOriginalSaleDate(e.target.value)}
              className="field-input font-mono text-sm"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Selling price *
            <input
              required
              disabled={isPending}
              inputMode="decimal"
              value={sellingPriceMajor}
              onChange={(e) => setSellingPriceMajor(e.target.value)}
              placeholder="e.g. 20.00"
              className="field-input font-mono tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Currency *
            <select
              required
              disabled={isPending}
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
          </label>
        </div>

        {currency !== baseCurrency ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Historical FX rate (1 {currency} → {baseCurrency}, optional if ledger rate exists)
            <input
              disabled={isPending}
              inputMode="decimal"
              value={manualExchangeRate}
              onChange={(e) => setManualExchangeRate(e.target.value)}
              placeholder="e.g. 120.0000"
              className="field-input font-mono tabular-nums"
            />
          </label>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Payment status *
            <select
              required
              disabled={isPending}
              value={paymentStatus}
              onChange={(e) =>
                handlePaymentStatusChange(e.target.value as PaymentStatus)
              }
              className="field-input"
            >
              <option value="paid">Paid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="due">Due (Unpaid)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Initial payment amount
            <input
              disabled={isPending || paymentStatus !== "partially_paid"}
              required={paymentStatus === "partially_paid"}
              inputMode="decimal"
              value={
                paymentStatus === "paid"
                  ? sellingPriceMajor
                  : paymentStatus === "due"
                    ? "0"
                    : initialPaymentAmountMajor
              }
              onChange={(e) => setInitialPaymentAmountMajor(e.target.value)}
              placeholder="e.g. 10.00"
              className="field-input font-mono tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Payment method
            <select
              disabled={isPending || paymentStatus === "due"}
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="field-input"
            >
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="mfs">MFS</option>
              <option value="card">Card</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>

        {paymentStatus !== "due" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Receiving account (Cash / Bank / MFS)
              <select
                disabled={isPending}
                value={financialAccountId}
                onChange={(e) => setFinancialAccountId(e.target.value)}
                className="field-input"
              >
                <option value="">Do not post to an account ledger</option>
                {matchingFinancialAccounts.map((fa) => (
                  <option key={fa.id} value={fa.id}>
                    {fa.name} ({fa.accountType.toUpperCase()} — {fa.currency})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-sm font-medium">
              Payment reference (optional)
              <input
                disabled={isPending}
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="e.g. TXN-98421 or receipt #"
                className="field-input font-mono text-sm"
              />
            </label>
          </div>
        ) : null}

        <label className="flex flex-col gap-1 text-sm font-medium">
          Notes (optional)
          <textarea
            rows={2}
            disabled={isPending}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Migrated from legacy spreadsheet, receipt #1042"
            className="field-input text-sm"
          />
        </label>
      </section>

      {/* Section 3: Subscription Period & Status */}
      <section className="surface-card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="m-0 text-base font-semibold">
            3. Subscription Period &amp; Status
          </h2>
          <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            Your entered Renewal Date is stored verbatim (UTC) — it is never
            recalculated from today.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Current period start *
            <input
              id={`${idPrefix}-period-start`}
              type="date"
              required
              disabled={isPending}
              value={periodStartDate}
              onChange={(e) => setPeriodStartDate(e.target.value)}
              className="field-input font-mono text-sm"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Current renewal date *
            <input
              id={`${idPrefix}-renewal-date`}
              type="date"
              required
              disabled={isPending}
              value={renewalDate}
              onChange={(e) => setRenewalDate(e.target.value)}
              className="field-input font-mono text-sm"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium">
            Subscription status *
            <select
              required
              disabled={isPending}
              value={subscriptionStatus}
              onChange={(e) =>
                setSubscriptionStatus(e.target.value as SubStatus)
              }
              className="field-input"
            >
              <option value="active" disabled={paymentStatus !== "paid"}>
                Active{paymentStatus !== "paid" ? " (requires Paid)" : ""}
              </option>
              <option value="pending_payment">Pending payment</option>
              <option value="past_due">Past due</option>
              <option value="paused">Paused</option>
              <option value="expired">Expired</option>
              <option value="canceled">Canceled</option>
            </select>
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link href="/subscriptions" className="btn-secondary">
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isPending || !activePlan}
          className="btn-primary"
        >
          {isPending ? "Saving..." : "Save Existing Subscription"}
        </button>
      </div>
    </form>
  );
}
