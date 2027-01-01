"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import {
  generateTelegramLinkAction,
  setCustomerArchivedAction,
} from "@/modules/customers/actions";

export function CustomerDetailActions({
  organizationId,
  customerId,
  isArchived,
  canUpdate,
  canArchive,
}: {
  organizationId: string;
  customerId: string;
  isArchived: boolean;
  canUpdate: boolean;
  canArchive: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [linkResult, setLinkResult] = useState<{
    deepLinkUrl: string | null;
    token: string;
    expiresAt: string;
    warning?: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function handleGenerateTelegramLink() {
    setErrorMsg(null);
    setLinkResult(null);
    startTransition(async () => {
      const res = await generateTelegramLinkAction({
        expectedOrganizationId: organizationId,
        customerId,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setLinkResult({
        ...res.data,
        warning: res.warning,
      });
    });
  }

  function handleToggleArchive() {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await setCustomerArchivedAction({
        expectedOrganizationId: organizationId,
        customerId,
        archived: !isArchived,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2.5">
        {canUpdate ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handleGenerateTelegramLink}
            className="btn-secondary text-sm"
          >
            Generate Telegram link
          </button>
        ) : null}
        {canArchive ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handleToggleArchive}
            className="btn-secondary text-sm"
          >
            {isArchived ? "Restore customer" : "Archive customer"}
          </button>
        ) : null}
      </div>

      {errorMsg ? (
        <AlertBanner tone="error" title="Action failed">
          {errorMsg}
        </AlertBanner>
      ) : null}

      {linkResult ? (
        <AlertBanner
          tone={linkResult.warning ? "warning" : "info"}
          title="One-time Telegram link generated (expires in 48 hours)"
        >
          {linkResult.warning ? <p className="m-0 mb-1">{linkResult.warning}</p> : null}
          {linkResult.deepLinkUrl ? (
            <p className="m-0 break-all font-mono text-xs">
              {linkResult.deepLinkUrl}
            </p>
          ) : (
            <p className="m-0 break-all font-mono text-xs">
              /start {linkResult.token}
            </p>
          )}
          <p className="m-0 mt-1 text-xs">
            This token is shown once and stored only as a SHA-256 hash.
          </p>
        </AlertBanner>
      ) : null}
    </div>
  );
}
