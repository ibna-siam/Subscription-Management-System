"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { COMMON_TIMEZONES } from "@/lib/timezones";
import type { CurrencyMetadata } from "@/modules/currency";
import { updateOrganizationSettingsAction } from "@/modules/organizations/actions";

export function OrganizationSettingsForm({
  organization,
  currencies,
  canEdit,
  baseCurrencyLocked,
}: {
  organization: {
    id: string;
    name: string;
    slug: string;
    logo: string | null;
    baseCurrency: string;
    baseCurrencyLockedAt: string | null;
    timezone: string;
    contactEmail: string | null;
    contactPhone: string | null;
    contactAddress: string | null;
    createdAt: string;
    updatedAt: string;
  };
  currencies: CurrencyMetadata[];
  canEdit: boolean;
  baseCurrencyLocked: boolean;
}) {
  const router = useRouter();
  const nameId = useId();
  const slugId = useId();
  const logoId = useId();
  const currencyId = useId();
  const tzId = useId();
  const emailId = useId();
  const phoneId = useId();
  const addressId = useId();

  const [name, setName] = useState(organization.name);
  const [logo, setLogo] = useState(organization.logo ?? "");
  const [baseCurrency, setBaseCurrency] = useState(organization.baseCurrency);
  const [timezone, setTimezone] = useState(organization.timezone);
  const [contactEmail, setContactEmail] = useState(
    organization.contactEmail ?? "",
  );
  const [contactPhone, setContactPhone] = useState(
    organization.contactPhone ?? "",
  );
  const [contactAddress, setContactAddress] = useState(
    organization.contactAddress ?? "",
  );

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
    if (!canEdit) return;
    setFeedback(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await updateOrganizationSettingsAction({
        expectedOrganizationId: organization.id,
        name,
        baseCurrency,
        timezone,
        logo: logo || undefined,
        contactEmail: contactEmail || undefined,
        contactPhone: contactPhone || undefined,
        contactAddress: contactAddress || undefined,
      });

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Settings update rejected",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        setFieldErrors(result.error.fieldErrors ?? {});
        return;
      }

      setFeedback({
        tone: "success",
        title: "Organization settings saved",
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {!canEdit ? (
        <AlertBanner tone="info" title="Read-only settings view">
          Your current organization role allows viewing organization governance
          settings, while only Owners and Admins can modify them.
        </AlertBanner>
      ) : null}

      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          title={feedback.title}
          correlationId={feedback.correlationId}
        >
          {feedback.detail}
        </AlertBanner>
      ) : null}

      <section
        aria-labelledby="identity-section"
        className="space-y-4 rounded-lg p-5 sm:p-6"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <h2 id="identity-section" className="m-0 text-base font-semibold">
          Organization identity
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-sm font-medium">
              Organization name<span aria-hidden="true"> *</span>
            </label>
            <input
              id={nameId}
              name="name"
              type="text"
              required
              disabled={!canEdit || isPending}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={fieldErrors.name ? "true" : undefined}
              className="field-input"
            />
            {fieldErrors.name?.[0] ? (
              <p
                className="m-0 text-xs font-medium"
                style={{ color: "var(--status-danger-fg)" }}
              >
                {fieldErrors.name[0]}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={slugId} className="text-sm font-medium">
              Workspace slug
            </label>
            <input
              id={slugId}
              name="slug"
              type="text"
              disabled
              value={organization.slug}
              className="field-input font-mono text-sm"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={logoId} className="text-sm font-medium">
            Logo URL (optional)
          </label>
          <input
            id={logoId}
            name="logo"
            type="url"
            autoComplete="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={!canEdit || isPending}
            value={logo}
            onChange={(e) => setLogo(e.target.value)}
            aria-invalid={fieldErrors.logo ? "true" : undefined}
            className="field-input"
          />
          {fieldErrors.logo?.[0] ? (
            <p
              className="m-0 text-xs font-medium"
              style={{ color: "var(--status-danger-fg)" }}
            >
              {fieldErrors.logo[0]}
            </p>
          ) : null}
        </div>
      </section>

      <section
        aria-labelledby="regional-section"
        className="space-y-4 rounded-lg p-5 sm:p-6"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <h2 id="regional-section" className="m-0 text-base font-semibold">
          Financial currency & timezone policy
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={currencyId} className="text-sm font-medium">
              Accounting base currency<span aria-hidden="true"> *</span>
            </label>
            <select
              id={currencyId}
              name="baseCurrency"
              disabled={!canEdit || baseCurrencyLocked || isPending}
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value)}
              aria-describedby={`${currencyId}-policy`}
              className="field-input"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name} ({c.symbol}, {c.exponent} decimals)
                </option>
              ))}
            </select>
            <p
              id={`${currencyId}-policy`}
              className="m-0 text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              {baseCurrencyLocked
                ? `Locked on ${organization.baseCurrencyLockedAt} after financial transactions were posted.`
                : "Allowed to change before the first posted financial transaction."}
            </p>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={tzId} className="text-sm font-medium">
              Operational timezone<span aria-hidden="true"> *</span>
            </label>
            <select
              id={tzId}
              name="timezone"
              disabled={!canEdit || isPending}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="field-input"
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
              {!COMMON_TIMEZONES.some((t) => t.value === timezone) ? (
                <option value={timezone}>{timezone}</option>
              ) : null}
            </select>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="contact-section"
        className="space-y-4 rounded-lg p-5 sm:p-6"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <h2 id="contact-section" className="m-0 text-base font-semibold">
          Business contact information
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={emailId} className="text-sm font-medium">
              Business contact email
            </label>
            <input
              id={emailId}
              name="contactEmail"
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={!canEdit || isPending}
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              aria-invalid={fieldErrors.contactEmail ? "true" : undefined}
              className="field-input"
            />
            {fieldErrors.contactEmail?.[0] ? (
              <p
                className="m-0 text-xs font-medium"
                style={{ color: "var(--status-danger-fg)" }}
              >
                {fieldErrors.contactEmail[0]}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={phoneId} className="text-sm font-medium">
              Business phone
            </label>
            <input
              id={phoneId}
              name="contactPhone"
              type="tel"
              autoComplete="tel"
              disabled={!canEdit || isPending}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="field-input"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={addressId} className="text-sm font-medium">
            Business address
          </label>
          <textarea
            id={addressId}
            name="contactAddress"
            rows={3}
            autoComplete="street-address"
            maxLength={300}
            disabled={!canEdit || isPending}
            value={contactAddress}
            onChange={(e) => setContactAddress(e.target.value)}
            className="field-input"
          />
        </div>

        <p
          className="m-0 text-xs tabular-nums"
          style={{ color: "var(--text-muted)" }}
        >
          Created: {organization.createdAt.slice(0, 19).replace("T", " ")} UTC.
          Last updated: {organization.updatedAt.slice(0, 19).replace("T", " ")}{" "}
          UTC.
        </p>
      </section>

      {canEdit ? (
        <div className="flex justify-end">
          <button type="submit" disabled={isPending} className="btn-primary">
            {isPending ? "Saving changes..." : "Save organization settings"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
