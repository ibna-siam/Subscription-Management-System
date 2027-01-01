"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import type { CurrencyMetadata } from "@/modules/currency";
import { createExchangeRateAction } from "@/modules/exchange-rates/actions";
import { RATE_SOURCES } from "@/modules/exchange-rates/service";

const SOURCE_LABELS: Record<(typeof RATE_SOURCES)[number], string> = {
  manual: "Manual operator entry",
  central_bank_reference: "Central bank reference",
  treasury_desk: "Treasury desk quote",
  correction_entry: "Append-only correction entry",
};

function defaultDateTimeLocal(): string {
  const now = new Date();
  const iso = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
  return iso;
}

export function AddExchangeRateForm({
  organizationId,
  defaultBaseCurrency,
  currencies,
}: {
  organizationId: string;
  defaultBaseCurrency: string;
  currencies: CurrencyMetadata[];
}) {
  const router = useRouter();
  const baseId = useId();
  const quoteId = useId();
  const rateId = useId();
  const effectiveId = useId();
  const sourceId = useId();
  const notesId = useId();

  const initialQuote =
    currencies.find((c) => c.code !== defaultBaseCurrency)?.code ?? "USD";

  const [baseCurrency, setBaseCurrency] = useState(defaultBaseCurrency);
  const [quoteCurrency, setQuoteCurrency] = useState(initialQuote);
  const [rate, setRate] = useState("");
  const [effectiveAt, setEffectiveAt] = useState(defaultDateTimeLocal);
  const [rateSource, setRateSource] =
    useState<(typeof RATE_SOURCES)[number]>("manual");
  const [notes, setNotes] = useState("");

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
    correlationId?: string;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setFieldErrors({});

    const parsedDate = new Date(effectiveAt);
    const isoEffective = Number.isNaN(parsedDate.getTime())
      ? effectiveAt
      : parsedDate.toISOString();

    startTransition(async () => {
      const result = await createExchangeRateAction({
        expectedOrganizationId: organizationId,
        baseCurrency,
        quoteCurrency,
        rate,
        effectiveAt: isoEffective,
        rateSource,
        notes: notes || undefined,
      });

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Could not record exchange rate",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        setFieldErrors(result.error.fieldErrors ?? {});
        return;
      }

      setRate("");
      setNotes("");
      setEffectiveAt(defaultDateTimeLocal());
      setFeedback({
        tone: "success",
        title: `Recorded 1 ${result.data.baseCurrency} = ${result.data.rate} ${result.data.quoteCurrency}`,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="add-fx-heading"
      className="space-y-4 rounded-lg p-5 sm:p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <div>
        <h2 id="add-fx-heading" className="m-0 text-base font-semibold">
          Record exchange rate
        </h2>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Entries are append-only. To supersede an earlier rate, record a new
          row with a newer effective date and time.
        </p>
      </div>

      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          title={feedback.title}
          correlationId={feedback.correlationId}
        >
          {feedback.detail}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1">
            <label htmlFor={baseId} className="text-sm font-medium">
              Base currency (1 unit)<span aria-hidden="true"> *</span>
            </label>
            <select
              id={baseId}
              name="baseCurrency"
              disabled={isPending}
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value)}
              className="field-input"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={quoteId} className="text-sm font-medium">
              Quote currency<span aria-hidden="true"> *</span>
            </label>
            <select
              id={quoteId}
              name="quoteCurrency"
              disabled={isPending}
              value={quoteCurrency}
              onChange={(e) => setQuoteCurrency(e.target.value)}
              aria-invalid={fieldErrors.quoteCurrency ? "true" : undefined}
              className="field-input"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
            {fieldErrors.quoteCurrency?.[0] ? (
              <p
                className="m-0 text-xs font-medium"
                style={{ color: "var(--status-danger-fg)" }}
              >
                {fieldErrors.quoteCurrency[0]}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={rateId} className="text-sm font-medium">
              Exchange rate<span aria-hidden="true"> *</span>
            </label>
            <input
              id={rateId}
              name="rate"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              required
              disabled={isPending}
              placeholder="e.g. 121.5000"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              aria-describedby={`${rateId}-direction`}
              aria-invalid={fieldErrors.rate ? "true" : undefined}
              className="field-input font-mono tabular-nums"
            />
            <p
              id={`${rateId}-direction`}
              className="m-0 text-xs tabular-nums"
              style={{ color: "var(--text-muted)" }}
            >
              Direction: 1 {baseCurrency} = {rate.trim() || "?"} {quoteCurrency}
            </p>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={effectiveId} className="text-sm font-medium">
              Effective date & time<span aria-hidden="true"> *</span>
            </label>
            <input
              id={effectiveId}
              name="effectiveAt"
              type="datetime-local"
              required
              disabled={isPending}
              value={effectiveAt}
              onChange={(e) => setEffectiveAt(e.target.value)}
              aria-invalid={fieldErrors.effectiveAt ? "true" : undefined}
              className="field-input tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
          <div className="flex flex-col gap-1 sm:col-span-4">
            <label htmlFor={sourceId} className="text-sm font-medium">
              Rate source
            </label>
            <select
              id={sourceId}
              name="rateSource"
              disabled={isPending}
              value={rateSource}
              onChange={(e) =>
                setRateSource(
                  e.target.value as (typeof RATE_SOURCES)[number],
                )
              }
              className="field-input"
            >
              {RATE_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABELS[src]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1 sm:col-span-5">
            <label htmlFor={notesId} className="text-sm font-medium">
              Reference or correction note (optional)
            </label>
            <input
              id={notesId}
              name="notes"
              type="text"
              maxLength={500}
              disabled={isPending}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="field-input"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={isPending}
              className="btn-primary w-full"
            >
              {isPending ? "Recording..." : "Record exchange rate"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
