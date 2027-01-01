"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { RoleBadge } from "@/components/ui/role-badge";
import type { OrganizationRole } from "@/db/schema";
import { COMMON_TIMEZONES } from "@/lib/timezones";
import type { CurrencyMetadata } from "@/modules/currency";
import {
  createOrganizationAction,
  switchOrganizationAction,
} from "@/modules/organizations/actions";

function generateSlugClient(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function OnboardingForm({
  currencies,
  existingOrgs,
  forceCreateMode,
}: {
  currencies: CurrencyMetadata[];
  existingOrgs: Array<{
    id: string;
    name: string;
    slug: string;
    baseCurrency: string;
    timezone: string;
    role: OrganizationRole;
  }>;
  forceCreateMode: boolean;
}) {
  const router = useRouter();
  const nameId = useId();
  const slugId = useId();
  const currencyId = useId();
  const tzId = useId();
  const emailId = useId();
  const phoneId = useId();
  const addressId = useId();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEditedManually, setSlugEditedManually] = useState(false);
  const [baseCurrency, setBaseCurrency] = useState("BDT");
  const [timezone, setTimezone] = useState("Asia/Dhaka");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactAddress, setContactAddress] = useState("");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [correlationId, setCorrelationId] = useState<string | undefined>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [isPending, startTransition] = useTransition();

  function handleNameChange(nextName: string) {
    setName(nextName);
    if (!slugEditedManually) {
      setSlug(generateSlugClient(nextName));
    }
  }

  function handleSelectExistingOrg(orgId: string) {
    setErrorMsg(null);
    startTransition(async () => {
      const result = await switchOrganizationAction(orgId);
      if (!result.ok) {
        setErrorMsg(result.error.message);
        setCorrelationId(result.error.correlationId);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    });
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});

    startTransition(async () => {
      const result = await createOrganizationAction({
        name,
        slug,
        baseCurrency,
        timezone,
        contactEmail: contactEmail || undefined,
        contactPhone: contactPhone || undefined,
        contactAddress: contactAddress || undefined,
      });

      if (!result.ok) {
        setErrorMsg(result.error.message);
        setCorrelationId(result.error.correlationId);
        setFieldErrors(result.error.fieldErrors ?? {});
        return;
      }

      router.push("/dashboard");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {existingOrgs.length > 0 && !forceCreateMode ? (
        <section
          aria-labelledby="existing-orgs-heading"
          className="surface-card p-6 sm:p-7"
        >
          <h2 id="existing-orgs-heading" className="m-0 text-lg font-semibold">
            Select an existing organization
          </h2>
          <p
            className="m-0 mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Choose one of your verified memberships to enter its workspace.
          </p>
          <ul className="m-0 mt-5 list-none space-y-2.5 p-0" role="list">
            {existingOrgs.map((org) => (
              <li
                key={org.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 transition-colors"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <p className="m-0 font-semibold">{org.name}</p>
                  <p
                    className="m-0 mt-0.5 text-xs tabular-nums"
                    style={{ color: "var(--text-muted)" }}
                  >
                    /{org.slug}, Base currency {org.baseCurrency}, {org.timezone}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <RoleBadge role={org.role} />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSelectExistingOrg(org.id)}
                    className="btn-primary text-sm"
                  >
                    Open workspace
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-labelledby="create-org-heading"
        className="surface-card p-6 sm:p-8"
      >
        <div className="space-y-4">
          <ol
            aria-label="Onboarding steps"
            className="m-0 flex flex-wrap list-none gap-2 p-0 text-xs font-semibold"
          >
            <li
              className="inline-flex items-center gap-2 rounded-full px-3 py-1"
              style={{
                backgroundColor: "var(--accent-blue-soft)",
                color: "var(--accent-blue)",
              }}
            >
              <span>1</span>
              <span>Workspace identity</span>
            </li>
            <li
              className="inline-flex items-center gap-2 rounded-full px-3 py-1"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              <span>2</span>
              <span>Base currency &amp; timezone</span>
            </li>
          </ol>

          <div>
            <h1 id="create-org-heading" className="m-0 text-2xl font-bold tracking-tight">
              {existingOrgs.length > 0
                ? "Create a new organization"
                : "Set up your organization workspace"}
            </h1>
            <p
              className="m-0 mt-1.5 text-sm leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              Every tenant operates with isolated data, staff roles, exchange rate
              history, and audit logs. Select your accounting base currency
              carefully: once the first financial transaction is posted, base
              currency is locked permanently.
            </p>
          </div>
        </div>

        {errorMsg ? (
          <div className="mt-4">
            <AlertBanner
              tone="error"
              title="Could not create organization"
              correlationId={correlationId}
            >
              {errorMsg}
            </AlertBanner>
          </div>
        ) : null}

        <form
          onSubmit={handleCreateSubmit}
          className="mt-6 space-y-5"
          noValidate
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={nameId} className="text-sm font-medium">
                Organization name<span aria-hidden="true"> *</span>
              </label>
              <input
                id={nameId}
                name="name"
                type="text"
                autoComplete="organization"
                required
                maxLength={100}
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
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
                Workspace URL slug<span aria-hidden="true"> *</span>
              </label>
              <input
                id={slugId}
                name="slug"
                type="text"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={48}
                value={slug}
                onChange={(e) => {
                  setSlugEditedManually(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                aria-describedby={`${slugId}-hint`}
                aria-invalid={fieldErrors.slug ? "true" : undefined}
                className="field-input font-mono text-sm"
              />
              <p
                id={`${slugId}-hint`}
                className="m-0 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Lowercase letters, digits, and single hyphens.
              </p>
              {fieldErrors.slug?.[0] ? (
                <p
                  className="m-0 text-xs font-medium"
                  style={{ color: "var(--status-danger-fg)" }}
                >
                  {fieldErrors.slug[0]}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={currencyId} className="text-sm font-medium">
                Base currency (ISO 4217)<span aria-hidden="true"> *</span>
              </label>
              <select
                id={currencyId}
                name="baseCurrency"
                required
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value)}
                aria-describedby={`${currencyId}-hint`}
                className="field-input"
              >
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name} ({c.symbol}, {c.exponent} decimals)
                  </option>
                ))}
              </select>
              <p
                id={`${currencyId}-hint`}
                className="m-0 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Editable only before the first posted financial transaction.
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={tzId} className="text-sm font-medium">
                Operational timezone<span aria-hidden="true"> *</span>
              </label>
              <select
                id={tzId}
                name="timezone"
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="field-input"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset
            className="m-0 space-y-4 rounded-md p-4"
            style={{ border: "1px solid var(--border-subtle)" }}
          >
            <legend className="px-1 text-sm font-semibold">
              Business contact details (optional)
            </legend>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor={emailId} className="text-sm font-medium">
                  Support or billing email
                </label>
                <input
                  id={emailId}
                  name="contactEmail"
                  type="email"
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="field-input"
                />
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
                rows={2}
                autoComplete="street-address"
                maxLength={300}
                value={contactAddress}
                onChange={(e) => setContactAddress(e.target.value)}
                className="field-input"
              />
            </div>
          </fieldset>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button type="submit" disabled={isPending} className="btn-primary">
              {isPending ? "Creating organization..." : "Create organization"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
