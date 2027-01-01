"use client";

import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { OrganizationRole } from "@/db/schema";
import { switchOrganizationAction } from "@/modules/organizations/actions";
import { RoleBadge } from "@/components/ui/role-badge";

export interface SwitcherOrgOption {
  id: string;
  name: string;
  slug: string;
  baseCurrency: string;
  role: OrganizationRole;
}

export function OrganizationSwitcher({
  activeOrg,
  organizations,
}: {
  activeOrg: SwitcherOrgOption;
  organizations: SwitcherOrgOption[];
}) {
  const router = useRouter();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [isPending, startTransition] = useTransition();
  const [switchError, setSwitchError] = useState<string | null>(null);

  function handleSwitch(targetOrgId: string) {
    if (targetOrgId === activeOrg.id) {
      if (detailsRef.current) detailsRef.current.open = false;
      return;
    }

    setSwitchError(null);
    startTransition(async () => {
      const result = await switchOrganizationAction(targetOrgId);
      if (!result.ok) {
        setSwitchError(result.error.message);
        return;
      }
      if (detailsRef.current) {
        detailsRef.current.open = false;
      }
      router.refresh();
    });
  }

  return (
    <div className="relative">
      <details ref={detailsRef} className="group">
        <summary
          className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm transition-colors"
          style={{
            backgroundColor: "var(--bg-subtle)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Building2
              className="h-4 w-4 shrink-0"
              style={{ color: "var(--accent)" }}
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="block truncate font-semibold">
                {activeOrg.name}
              </span>
              <span
                className="block truncate text-xs tabular-nums"
                style={{ color: "var(--text-muted)" }}
              >
                {activeOrg.baseCurrency} ({activeOrg.role})
              </span>
            </span>
          </span>
          <ChevronsUpDown
            className="h-4 w-4 shrink-0"
            style={{ color: "var(--text-muted)" }}
            aria-hidden="true"
          />
        </summary>

        <div
          className="absolute inset-x-0 z-30 mt-1.5 rounded-md p-2 shadow-lg"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-strong)",
          }}
        >
          <p
            className="m-0 px-2 py-1 text-xs font-medium"
            style={{ color: "var(--text-muted)" }}
          >
            Your organizations ({organizations.length})
          </p>

          {switchError ? (
            <p
              role="alert"
              className="mx-2 my-1 text-xs font-medium"
              style={{ color: "var(--status-danger-fg)" }}
            >
              {switchError}
            </p>
          ) : null}

          <ul className="m-0 mt-1 list-none space-y-1 p-0" role="list">
            {organizations.map((org) => {
              const isCurrent = org.id === activeOrg.id;
              return (
                <li key={org.id}>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSwitch(org.id)}
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-start text-sm transition-colors"
                    style={{
                      backgroundColor: isCurrent
                        ? "var(--accent-soft)"
                        : "transparent",
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {org.name}
                      </span>
                      <span
                        className="block truncate text-xs tabular-nums"
                        style={{ color: "var(--text-muted)" }}
                      >
                        /{org.slug} ({org.baseCurrency})
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <RoleBadge role={org.role} />
                      {isCurrent ? (
                        <Check
                          className="h-4 w-4"
                          style={{ color: "var(--accent)" }}
                          aria-hidden="true"
                        />
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div
            className="mt-2 pt-2"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <Link
              href="/onboarding?mode=create"
              onClick={() => {
                if (detailsRef.current) detailsRef.current.open = false;
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-2 text-xs font-semibold no-underline transition-colors hover:underline"
              style={{ color: "var(--accent)" }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Create another organization
            </Link>
          </div>
        </div>
      </details>
    </div>
  );
}
