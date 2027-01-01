"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import type { CurrencyMetadata } from "@/modules/currency";
import { createCustomerAction } from "@/modules/customers/actions";

export function CreateCustomerForm({
  organizationId,
  currencies,
}: {
  organizationId: string;
  currencies: CurrencyMetadata[];
}) {
  const router = useRouter();
  const nameId = useId();
  const companyId = useId();
  const emailId = useId();
  const phoneId = useId();
  const currencyId = useId();
  const tgId = useId();
  const notesId = useId();

  const [displayName, setDisplayName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [billingCurrency, setBillingCurrency] = useState("");
  const [telegramUsername, setTelegramUsername] = useState("");
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning" | "error";
    title: string;
    detail?: string;
    correlationId?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await createCustomerAction({
        expectedOrganizationId: organizationId,
        displayName,
        companyName: companyName || undefined,
        email: email || undefined,
        phone: phone || undefined,
        billingCurrency: billingCurrency || undefined,
        telegramUsername: telegramUsername || undefined,
        notes: notes || undefined,
      });

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Could not create customer",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        return;
      }

      setDisplayName("");
      setCompanyName("");
      setEmail("");
      setPhone("");
      setBillingCurrency("");
      setTelegramUsername("");
      setNotes("");
      setFeedback({
        tone: result.warning ? "warning" : "success",
        title: `Customer ${result.data.customerCode} created`,
        detail: result.warning,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="create-customer-heading"
      className="rounded-lg p-5 sm:p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "var(--surface-shadow)",
      }}
    >
      <h2 id="create-customer-heading" className="m-0 text-base font-semibold">
        Add customer
      </h2>

      {feedback ? (
        <div className="mt-3">
          <AlertBanner
            tone={feedback.tone}
            title={feedback.title}
            correlationId={feedback.correlationId}
          >
            {feedback.detail}
          </AlertBanner>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-sm font-medium">
              Full name<span aria-hidden="true"> *</span>
            </label>
            <input
              id={nameId}
              required
              disabled={isPending}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="field-input"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={companyId} className="text-sm font-medium">
              Company name
            </label>
            <input
              id={companyId}
              disabled={isPending}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="field-input"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={emailId} className="text-sm font-medium">
              Email address
            </label>
            <input
              id={emailId}
              type="email"
              disabled={isPending}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="field-input"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={phoneId} className="text-sm font-medium">
              Phone number
            </label>
            <input
              id={phoneId}
              type="tel"
              disabled={isPending}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="field-input"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={currencyId} className="text-sm font-medium">
              Preferred billing currency
            </label>
            <select
              id={currencyId}
              disabled={isPending}
              value={billingCurrency}
              onChange={(e) => setBillingCurrency(e.target.value)}
              className="field-input"
            >
              <option value="">Default (org base currency)</option>
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={tgId} className="text-sm font-medium">
              Telegram username
            </label>
            <input
              id={tgId}
              disabled={isPending}
              placeholder="e.g. rahim_h"
              value={telegramUsername}
              onChange={(e) => setTelegramUsername(e.target.value)}
              className="field-input"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-60 flex-1 flex-col gap-1">
            <label htmlFor={notesId} className="text-sm font-medium">
              Internal notes (never store passwords)
            </label>
            <input
              id={notesId}
              disabled={isPending}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="field-input"
            />
          </div>
          <button type="submit" disabled={isPending} className="btn-primary">
            {isPending ? "Saving..." : "Create customer"}
          </button>
        </div>
      </form>
    </section>
  );
}
