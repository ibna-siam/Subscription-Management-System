"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  createPlanAction,
  togglePlanActiveAction,
  updatePlanAction,
} from "@/modules/catalog/actions";
import type { CurrencyMetadata } from "@/modules/currency";

export function CreatePlanForm({
  organizationId,
  defaultCurrency,
  products,
  currencies,
}: {
  organizationId: string;
  defaultCurrency: string;
  products: Array<{ id: string; name: string; sku: string }>;
  currencies: CurrencyMetadata[];
}) {
  const router = useRouter();
  const productIdEl = useId();
  const nameId = useId();
  const presetId = useId();
  const intervalId = useId();
  const countId = useId();
  const currId = useId();
  const priceId = useId();
  const graceId = useId();
  const modeId = useId();

  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [name, setName] = useState("");
  const [billingInterval, setBillingInterval] = useState("month");
  const [intervalCount, setIntervalCount] = useState(1);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [priceMajor, setPriceMajor] = useState("");
  const [graceDays, setGraceDays] = useState(3);
  const [renewalMode, setRenewalMode] = useState("automated_workflow");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function applyPreset(preset: string) {
    if (preset === "1m") {
      setBillingInterval("month");
      setIntervalCount(1);
    } else if (preset === "3m") {
      setBillingInterval("month");
      setIntervalCount(3);
    } else if (preset === "6m") {
      setBillingInterval("month");
      setIntervalCount(6);
    } else if (preset === "12m") {
      setBillingInterval("month");
      setIntervalCount(12);
    } else if (preset === "30d") {
      setBillingInterval("day");
      setIntervalCount(30);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createPlanAction({
        expectedOrganizationId: organizationId,
        productId,
        name,
        billingInterval,
        intervalCount,
        currency,
        priceMajor,
        defaultGracePeriodDays: graceDays,
        defaultRenewalMode: renewalMode,
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Could not create plan",
          detail: res.error.message,
        });
        return;
      }
      setName("");
      setPriceMajor("");
      setFeedback({ tone: "success", title: "Subscription plan created" });
      router.refresh();
    });
  }

  if (products.length === 0) {
    return (
      <AlertBanner tone="info" title="Create a product first">
        Subscription plans must be attached to an active product.
      </AlertBanner>
    );
  }

  return (
    <section
      className="rounded-lg p-5 sm:p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "var(--surface-shadow)",
      }}
    >
      <h2 className="m-0 text-base font-semibold">Create subscription plan</h2>
      {feedback ? (
        <div className="mt-3">
          <AlertBanner tone={feedback.tone} title={feedback.title}>
            {feedback.detail}
          </AlertBanner>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1">
            <label htmlFor={productIdEl} className="text-sm font-medium">
              Product<span aria-hidden="true"> *</span>
            </label>
            <select
              id={productIdEl}
              required
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="field-input"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-sm font-medium">
              Plan name<span aria-hidden="true"> *</span>
            </label>
            <input
              id={nameId}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Monthly Pro"
              className="field-input"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={currId} className="text-sm font-medium">
              Currency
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
          <div className="flex flex-col gap-1">
            <label htmlFor={priceId} className="text-sm font-medium">
              Price<span aria-hidden="true"> *</span>
            </label>
            <input
              id={priceId}
              required
              inputMode="decimal"
              value={priceMajor}
              onChange={(e) => setPriceMajor(e.target.value)}
              placeholder="e.g. 20.00"
              className="field-input font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 sm:items-end">
          <div className="flex flex-col gap-1">
            <label htmlFor={presetId} className="text-xs font-medium">
              Duration preset
            </label>
            <select
              id={presetId}
              defaultValue="1m"
              onChange={(e) => applyPreset(e.target.value)}
              className="field-input"
            >
              <option value="1m">1 month</option>
              <option value="3m">3 months</option>
              <option value="6m">6 months</option>
              <option value="12m">12 months</option>
              <option value="30d">Custom 30 days</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={countId} className="text-xs font-medium">
              Interval count
            </label>
            <input
              id={countId}
              type="number"
              min={1}
              max={3650}
              value={intervalCount}
              onChange={(e) => setIntervalCount(Number(e.target.value) || 1)}
              className="field-input tabular-nums"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={intervalId} className="text-xs font-medium">
              Interval unit
            </label>
            <select
              id={intervalId}
              value={billingInterval}
              onChange={(e) => setBillingInterval(e.target.value)}
              className="field-input"
            >
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
              <option value="year">Year</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={graceId} className="text-xs font-medium">
              Grace period (days)
            </label>
            <input
              id={graceId}
              type="number"
              min={0}
              max={90}
              value={graceDays}
              onChange={(e) => setGraceDays(Number(e.target.value) || 0)}
              className="field-input tabular-nums"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={modeId} className="text-xs font-medium">
              Renewal mode
            </label>
            <select
              id={modeId}
              value={renewalMode}
              onChange={(e) => setRenewalMode(e.target.value)}
              className="field-input"
            >
              <option value="automated_workflow">Auto workflow</option>
              <option value="manual">Manual</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={isPending} className="btn-primary">
            {isPending ? "Saving..." : "Create plan"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function PlanRowActions({
  organizationId,
  plan,
  currencies,
  canUpdate,
  canArchive,
}: {
  organizationId: string;
  plan: {
    id: string;
    productId: string;
    name: string;
    billingInterval: string;
    intervalCount: number;
    currency: string;
    priceMajor: string;
    defaultGracePeriodDays: number;
    defaultRenewalMode: string;
    isActive: boolean;
  };
  currencies: CurrencyMetadata[];
  canUpdate: boolean;
  canArchive: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [name, setName] = useState(plan.name);
  const [priceMajor, setPriceMajor] = useState(plan.priceMajor);
  const [currency, setCurrency] = useState(plan.currency);
  const [billingInterval, setBillingInterval] = useState(plan.billingInterval);
  const [intervalCount, setIntervalCount] = useState(plan.intervalCount);
  const [graceDays, setGraceDays] = useState(plan.defaultGracePeriodDays);
  const [renewalMode, setRenewalMode] = useState(plan.defaultRenewalMode);
  const [err, setErr] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    startTransition(async () => {
      const res = await updatePlanAction({
        expectedOrganizationId: organizationId,
        planId: plan.id,
        productId: plan.productId,
        name,
        billingInterval,
        intervalCount,
        currency,
        priceMajor,
        defaultGracePeriodDays: graceDays,
        defaultRenewalMode: renewalMode,
      });
      if (!res.ok) {
        setErr(res.error.message);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  function executeToggle() {
    setConfirmArchiveOpen(false);
    setErr(null);
    startTransition(async () => {
      const res = await togglePlanActiveAction({
        expectedOrganizationId: organizationId,
        planId: plan.id,
        productId: plan.productId,
        isActive: !plan.isActive,
      });
      if (!res.ok) {
        setErr(res.error.message);
        return;
      }
      router.refresh();
    });
  }

  function handleToggle() {
    if (plan.isActive) {
      setConfirmArchiveOpen(true);
      return;
    }
    executeToggle();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {canUpdate ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setName(plan.name);
              setPriceMajor(plan.priceMajor);
              setCurrency(plan.currency);
              setBillingInterval(plan.billingInterval);
              setIntervalCount(plan.intervalCount);
              setGraceDays(plan.defaultGracePeriodDays);
              setRenewalMode(plan.defaultRenewalMode);
              setErr(null);
              setEditing((v) => !v);
            }}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
          >
            {editing ? "Close" : "Edit"}
          </button>
        ) : null}
        {canArchive ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handleToggle}
            className={
              plan.isActive
                ? "btn-danger min-h-8 px-2.5 py-1 text-xs"
                : "btn-secondary min-h-8 px-2.5 py-1 text-xs"
            }
          >
            {plan.isActive ? "Archive" : "Restore"}
          </button>
        ) : null}
      </div>

      {err ? (
        <p className="m-0 text-xs" style={{ color: "var(--status-danger-fg)" }}>
          {err}
        </p>
      ) : null}

      {editing ? (
        <form
          onSubmit={handleSave}
          className="surface-card-soft space-y-2 p-2.5 text-xs"
        >
          <input
            required
            aria-label="Plan name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="field-input w-full text-xs"
          />
          <div className="flex gap-1.5">
            <select
              aria-label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="field-input w-24 text-xs"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
            <input
              required
              aria-label="Price"
              inputMode="decimal"
              value={priceMajor}
              onChange={(e) => setPriceMajor(e.target.value)}
              className="field-input w-24 font-mono text-xs tabular-nums"
            />
          </div>
          <div className="flex gap-1.5">
            <input
              type="number"
              min={1}
              max={3650}
              aria-label="Interval count"
              value={intervalCount}
              onChange={(e) => setIntervalCount(Number(e.target.value) || 1)}
              className="field-input w-16 text-xs tabular-nums"
            />
            <select
              aria-label="Interval unit"
              value={billingInterval}
              onChange={(e) => setBillingInterval(e.target.value)}
              className="field-input flex-1 text-xs"
            >
              <option value="day">day</option>
              <option value="week">week</option>
              <option value="month">month</option>
              <option value="year">year</option>
            </select>
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="btn-secondary min-h-7 px-2 py-0.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="btn-primary min-h-7 px-2 py-0.5 text-xs"
            >
              Save
            </button>
          </div>
        </form>
      ) : null}
      <ConfirmDialog
        open={confirmArchiveOpen}
        title={`Archive plan "${plan.name}"?`}
        description="Archived plans cannot be selected for new sales or renewals until restored."
        confirmLabel="Archive plan"
        cancelLabel="Cancel"
        isDanger
        isPending={isPending}
        onConfirm={executeToggle}
        onCancel={() => setConfirmArchiveOpen(false)}
      />
    </div>
  );
}
