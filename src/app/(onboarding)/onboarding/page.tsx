import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/ui/brand-mark";
import { listSupportedCurrencies } from "@/modules/currency";
import { getOptionalSessionContext } from "@/modules/organizations/context";
import { listUserOrganizations } from "@/modules/organizations/service";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = {
  title: "Organization Onboarding",
};

export const dynamic = "force-dynamic";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const sessionCtx = await getOptionalSessionContext();
  if (!sessionCtx) {
    redirect("/login?next=/onboarding");
  }

  const params = await searchParams;
  const memberships = await listUserOrganizations(sessionCtx.user.id);
  const currencies = listSupportedCurrencies({ includeExtended: true });

  return (
    <div className="min-h-dvh px-4 py-8 sm:px-8 sm:py-12">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-6">
        <header className="surface-card flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <BrandMark size={34} />
            <div>
              <p
                className="m-0 text-sm font-bold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                Subscription Ledger
              </p>
              <p
                className="m-0 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Workspace setup &amp; tenant selection
              </p>
            </div>
          </div>
          <span
            className="rounded-full px-3 py-1 text-xs font-medium"
            style={{
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-secondary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            {sessionCtx.user.email}
          </span>
        </header>

        <OnboardingForm
          currencies={currencies}
          existingOrgs={memberships.map((m) => ({
            id: m.organization.id,
            name: m.organization.name,
            slug: m.organization.slug,
            baseCurrency: m.organization.baseCurrency,
            timezone: m.organization.timezone,
            role: m.role,
          }))}
          forceCreateMode={params.mode === "create"}
        />
      </main>
    </div>
  );
}
