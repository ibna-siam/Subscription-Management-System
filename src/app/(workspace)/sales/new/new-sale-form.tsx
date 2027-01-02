"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useMemo, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import {
  formatMinorUnitsToMajorString,
  type CurrencyMetadata,
  parseMajorToMinorUnits,
} from "@/modules/currency";
import { createCustomerAction } from "@/modules/customers/actions";
import { createSaleAction, recordPaymentAction } from "@/modules/sales/actions";

export interface SalePlanOption {
  id: string;
  productId: string;
  productName: string;
  planName: string;
  intervalLabel: string;
  currency: string;
  priceMinor: string;
  priceMajor: string;
}

type PaymentMode = "none" | "full" | "partial";
type PaymentMethod = "cash" | "bank_transfer" | "mfs" | "card" | "other";

export function NewSaleForm({
  organizationId,
  baseCurrency,
  initialCustomerId,
  initialProductId,
  canCreateCustomer,
  canRecordPayment,
  customers: initialCustomers,
  plans,
  currencies,
}: {
  organizationId: string;
  baseCurrency: string;
  initialCustomerId?: string;
  initialProductId?: string;
  canCreateCustomer: boolean;
  canRecordPayment: boolean;
  customers: Array<{ id: string; label: string }>;
  plans: SalePlanOption[];
  currencies: CurrencyMetadata[];
}) {
  const router = useRouter();
  const custId = useId();
  const currId = useId();
  const prodIdEl = useId();
  const planIdEl = useId();
  const qtyId = useId();
  const fxId = useId();
  const discountId = useId();
  const notesId = useId();
  const payModeId = useId();
  const payMethodId = useId();
  const payAmtId = useId();
  const payRefId = useId();

  const [customerList, setCustomerList] = useState(initialCustomers);
  const preselectedCustomer =
    initialCustomerId && initialCustomers.some((c) => c.id === initialCustomerId)
      ? initialCustomerId
      : (initialCustomers[0]?.id ?? "");

  const [customerId, setCustomerId] = useState(preselectedCustomer);
  const [showInlineCustomer, setShowInlineCustomer] = useState(
    initialCustomers.length === 0 && canCreateCustomer,
  );
  const [newCustName, setNewCustName] = useState("");
  const [newCustEmail, setNewCustEmail] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  const products = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const p of plans) {
      if (!map.has(p.productId)) {
        map.set(p.productId, { id: p.productId, name: p.productName });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [plans]);

  const defaultProductId =
    initialProductId && products.some((p) => p.id === initialProductId)
      ? initialProductId
      : (products[0]?.id ?? "");

  const [selectedProductId, setSelectedProductId] = useState(defaultProductId);
  const plansForProduct = useMemo(
    () => plans.filter((p) => p.productId === selectedProductId),
    [plans, selectedProductId],
  );

  const [planId, setPlanId] = useState(plansForProduct[0]?.id ?? plans[0]?.id ?? "");
  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === planId) ?? plansForProduct[0] ?? null,
    [plans, plansForProduct, planId],
  );

  const [currency, setCurrency] = useState(
    selectedPlan?.currency ?? baseCurrency,
  );
  const [quantity, setQuantity] = useState(1);
  const [discountMajor, setDiscountMajor] = useState("");
  const [manualExchangeRate, setManualExchangeRate] = useState("");
  const [notes, setNotes] = useState("");

  const [paymentMode, setPaymentMode] = useState<PaymentMode>("none");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [partialAmountMajor, setPartialAmountMajor] = useState("");
  const [paymentReference, setPaymentReference] = useState("");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [partialSuccess, setPartialSuccess] = useState<{
    saleId: string;
    saleNumber: string;
    paymentError: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const previewTotals = useMemo(() => {
    if (!selectedPlan) return null;
    try {
      const unitMinor = BigInt(selectedPlan.priceMinor);
      const safeQty = BigInt(Math.max(1, quantity));
      const subtotalMinor = unitMinor * safeQty;
      const discountMinor = discountMajor.trim()
        ? parseMajorToMinorUnits(discountMajor.trim(), currency)
        : 0n;
      const totalMinor =
        subtotalMinor > discountMinor ? subtotalMinor - discountMinor : 0n;
      return {
        subtotalMajor: formatMinorUnitsToMajorString(subtotalMinor, currency),
        discountMajor: formatMinorUnitsToMajorString(discountMinor, currency),
        totalMajor: formatMinorUnitsToMajorString(totalMinor, currency),
        totalMinor,
      };
    } catch {
      return null;
    }
  }, [selectedPlan, quantity, discountMajor, currency]);

  function handleProductChange(nextProdId: string) {
    setSelectedProductId(nextProdId);
    const matching = plans.filter((p) => p.productId === nextProdId);
    const first = matching[0];
    if (first) {
      setPlanId(first.id);
      setCurrency(first.currency);
    }
  }

  async function handleInlineCreateCustomer() {
    if (!newCustName.trim()) {
      setErrorMsg("Enter a customer name before adding.");
      return;
    }
    setErrorMsg(null);
    setCreatingCustomer(true);
    try {
      const res = await createCustomerAction({
        expectedOrganizationId: organizationId,
        displayName: newCustName.trim(),
        email: newCustEmail.trim() || undefined,
        phone: newCustPhone.trim() || undefined,
        billingCurrency: currency,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      const nextOption = {
        id: res.data.id,
        label: `${newCustName.trim()} (${res.data.customerCode})`,
      };
      setCustomerList((prev) => [nextOption, ...prev]);
      setCustomerId(res.data.id);
      setNewCustName("");
      setNewCustEmail("");
      setNewCustPhone("");
      setShowInlineCustomer(false);
    } finally {
      setCreatingCustomer(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setPartialSuccess(null);

    if (!customerId) {
      setErrorMsg("Please select or create a customer first.");
      return;
    }
    if (!planId) {
      setErrorMsg("Please select a product and plan.");
      return;
    }

    const amountToRecord =
      canRecordPayment && paymentMode === "full"
        ? (previewTotals?.totalMajor ?? "")
        : canRecordPayment && paymentMode === "partial"
          ? partialAmountMajor.trim()
          : "";

    if (canRecordPayment && paymentMode !== "none" && !amountToRecord) {
      setErrorMsg("Enter a valid payment amount or choose Pending / record later.");
      return;
    }

    startTransition(async () => {
      const saleRes = await createSaleAction({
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

      if (!saleRes.ok) {
        setErrorMsg(saleRes.error.message);
        return;
      }

      if (canRecordPayment && paymentMode !== "none" && amountToRecord) {
        const payRes = await recordPaymentAction({
          expectedOrganizationId: organizationId,
          saleId: saleRes.data.id,
          amountMajor: amountToRecord,
          currency,
          paymentMethod,
          paymentReference: paymentReference.trim() || undefined,
          paidAt: new Date().toISOString().slice(0, 10),
          notes: "Recorded during guided sale creation",
        });

        if (!payRes.ok) {
          setPartialSuccess({
            saleId: saleRes.data.id,
            saleNumber: saleRes.data.saleNumber,
            paymentError: payRes.error.message,
          });
          return;
        }
      }

      router.push(`/sales/${saleRes.data.id}`);
      router.refresh();
    });
  }

  if (plans.length === 0) {
    return (
      <AlertBanner tone="info" title="Add a product & plan first">
        Create at least one active product and subscription plan before creating
        a sale.{" "}
        <Link href="/products" className="font-semibold underline">
          Go to Products
        </Link>
      </AlertBanner>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="surface-card space-y-6 p-5 sm:p-6"
    >
      {errorMsg ? (
        <AlertBanner tone="error" title="Could not complete sale">
          {errorMsg}
        </AlertBanner>
      ) : null}

      {partialSuccess ? (
        <AlertBanner tone="warning" title={`Sale ${partialSuccess.saleNumber} created — payment failed`}>
          The sale was saved as open, but payment could not be recorded:{" "}
          {partialSuccess.paymentError}.{" "}
          <Link
            href={`/sales/${partialSuccess.saleId}`}
            className="font-semibold underline"
          >
            Open sale to record payment
          </Link>
        </AlertBanner>
      ) : null}

      {/* Step 1: Customer */}
      <fieldset className="space-y-3 border-0 p-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-bold">1. Customer</legend>
          {canCreateCustomer ? (
            <button
              type="button"
              onClick={() => setShowInlineCustomer((prev) => !prev)}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              {showInlineCustomer ? "Choose existing" : "+ New customer inline"}
            </button>
          ) : null}
        </div>

        {showInlineCustomer ? (
          <div className="surface-card-soft grid gap-3 p-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium">Full name *</label>
              <input
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="Customer name"
                className="field-input text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium">Email (optional)</label>
              <input
                type="email"
                value={newCustEmail}
                onChange={(e) => setNewCustEmail(e.target.value)}
                placeholder="customer@example.com"
                className="field-input text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium">Phone (optional)</label>
              <input
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
                placeholder="+880..."
                className="field-input text-sm"
              />
            </div>
            <div className="flex justify-end sm:col-span-3">
              <button
                type="button"
                disabled={creatingCustomer}
                onClick={handleInlineCreateCustomer}
                className="btn-primary px-3 py-1.5 text-xs"
              >
                {creatingCustomer ? "Adding..." : "Save & select customer"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <label htmlFor={custId} className="visually-hidden">
              Customer
            </label>
            <select
              id={custId}
              required
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="field-input"
            >
              {customerList.length === 0 ? (
                <option value="">No active customers yet</option>
              ) : (
                customerList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))
              )}
            </select>
          </div>
        )}
      </fieldset>

      {/* Step 2: Product & Plan */}
      <fieldset className="space-y-3 border-0 p-0">
        <legend className="text-sm font-bold">2. Product &amp; subscription plan</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={prodIdEl} className="text-xs font-medium">
              Product *
            </label>
            <select
              id={prodIdEl}
              value={selectedProductId}
              onChange={(e) => handleProductChange(e.target.value)}
              className="field-input"
            >
              {products.map((prod) => (
                <option key={prod.id} value={prod.id}>
                  {prod.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={planIdEl} className="text-xs font-medium">
              Plan &amp; duration *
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
              {plansForProduct.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.planName} ({p.intervalLabel}) — {p.priceMajor} {p.currency}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={qtyId} className="text-xs font-medium">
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
            <label htmlFor={discountId} className="text-xs font-medium">
              Discount ({currency})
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

          <div className="flex flex-col gap-1">
            <label htmlFor={currId} className="text-xs font-medium">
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

          {currency !== baseCurrency ? (
            <div className="flex flex-col gap-1">
              <label htmlFor={fxId} className="text-xs font-medium">
                FX rate override (1 {currency} = ? {baseCurrency})
              </label>
              <input
                id={fxId}
                inputMode="decimal"
                value={manualExchangeRate}
                onChange={(e) => setManualExchangeRate(e.target.value)}
                placeholder="Latest ledger rate"
                className="field-input font-mono tabular-nums"
              />
            </div>
          ) : null}
        </div>
      </fieldset>

      {/* Step 3: Optional Immediate Payment */}
      {canRecordPayment ? (
        <fieldset className="space-y-3 border-0 p-0">
          <legend className="text-sm font-bold">3. Payment (optional)</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={payModeId} className="text-xs font-medium">
                Payment status
              </label>
              <select
                id={payModeId}
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="field-input"
              >
                <option value="none">Pending — record payment later</option>
                <option value="full">
                  Paid in full ({previewTotals ? `${previewTotals.totalMajor} ${currency}` : "total"})
                </option>
                <option value="partial">Partial payment now</option>
              </select>
            </div>

            {paymentMode !== "none" ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={payMethodId} className="text-xs font-medium">
                  Payment method
                </label>
                <select
                  id={payMethodId}
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="field-input"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="mfs">Mobile financial service (MFS)</option>
                  <option value="card">Card</option>
                  <option value="other">Other</option>
                </select>
              </div>
            ) : null}

            {paymentMode === "partial" ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={payAmtId} className="text-xs font-medium">
                  Amount received ({currency}) *
                </label>
                <input
                  id={payAmtId}
                  inputMode="decimal"
                  required
                  value={partialAmountMajor}
                  onChange={(e) => setPartialAmountMajor(e.target.value)}
                  placeholder="0.00"
                  className="field-input font-mono tabular-nums"
                />
              </div>
            ) : null}

            {paymentMode !== "none" ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={payRefId} className="text-xs font-medium">
                  Payment reference (optional)
                </label>
                <input
                  id={payRefId}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Receipt / TXN ID"
                  className="field-input font-mono text-xs"
                />
              </div>
            ) : null}
          </div>
        </fieldset>
      ) : null}

      <div className="flex flex-col gap-1">
        <label htmlFor={notesId} className="text-xs font-medium">
          Notes (optional)
        </label>
        <input
          id={notesId}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="field-input"
        />
      </div>

      {/* Review Summary */}
      {previewTotals ? (
        <div className="surface-card-soft flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm">
          <div className="space-y-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            <p className="m-0">
              Subtotal: <span className="font-mono tabular-nums">{previewTotals.subtotalMajor} {currency}</span>
            </p>
            <p className="m-0">
              Discount: <span className="font-mono tabular-nums">{previewTotals.discountMajor} {currency}</span>
            </p>
          </div>
          <div className="text-right">
            <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
              Estimated total
            </span>
            <span className="font-mono text-xl font-bold tabular-nums">
              {previewTotals.totalMajor} {currency}
            </span>
          </div>
        </div>
      ) : null}

      <div className="flex justify-end gap-3">
        <button type="submit" disabled={isPending} className="btn-primary">
          {isPending
            ? paymentMode !== "none"
              ? "Posting sale & payment..."
              : "Posting sale..."
            : paymentMode !== "none"
              ? "Complete sale & record payment"
              : "Complete sale"}
        </button>
      </div>
    </form>
  );
}
