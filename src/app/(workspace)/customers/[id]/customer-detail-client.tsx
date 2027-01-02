"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  generateTelegramLinkAction,
  setCustomerArchivedAction,
  updateCustomerAction,
} from "@/modules/customers/actions";

export interface CustomerEditableValues {
  displayName: string;
  companyName: string;
  email: string;
  phone: string;
  address: string;
  billingCurrency: string;
  timezone: string;
  telegramUsername: string;
  notes: string;
}

export function CustomerDetailActions({
  organizationId,
  customerId,
  isArchived,
  initialValues,
  canUpdate,
  canArchive,
}: {
  organizationId: string;
  customerId: string;
  isArchived: boolean;
  initialValues: CustomerEditableValues;
  canUpdate: boolean;
  canArchive: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showEdit, setShowEdit] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [form, setForm] = useState<CustomerEditableValues>(initialValues);
  const [linkResult, setLinkResult] = useState<{
    deepLinkUrl: string | null;
    token: string;
    expiresAt: string;
    warning?: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    startTransition(async () => {
      const res = await updateCustomerAction({
        expectedOrganizationId: organizationId,
        customerId,
        displayName: form.displayName,
        companyName: form.companyName || undefined,
        email: form.email || undefined,
        phone: form.phone || undefined,
        address: form.address || undefined,
        billingCurrency: form.billingCurrency || undefined,
        timezone: form.timezone || undefined,
        telegramUsername: form.telegramUsername || undefined,
        notes: form.notes || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setShowEdit(false);
      setSuccessMsg("Customer details updated.");
      router.refresh();
    });
  }

  function handleGenerateTelegramLink() {
    setErrorMsg(null);
    setSuccessMsg(null);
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

  function executeToggleArchive() {
    setConfirmArchiveOpen(false);
    setErrorMsg(null);
    setSuccessMsg(null);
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
      setSuccessMsg(isArchived ? "Customer restored." : "Customer archived.");
      router.refresh();
    });
  }

  function handleToggleArchive() {
    if (!isArchived) {
      setConfirmArchiveOpen(true);
      return;
    }
    executeToggleArchive();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2.5">
        {canUpdate ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setForm(initialValues);
              setShowEdit((prev) => !prev);
            }}
            className="btn-secondary text-sm"
          >
            {showEdit ? "Cancel edit" : "Edit customer"}
          </button>
        ) : null}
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
            className={isArchived ? "btn-secondary text-sm" : "btn-danger text-sm"}
          >
            {isArchived ? "Restore customer" : "Archive customer"}
          </button>
        ) : null}
      </div>

      {showEdit && canUpdate ? (
        <section className="surface-card p-5">
          <h2 className="m-0 mb-3 text-base font-semibold">Edit customer details</h2>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs font-medium">
                Full name *
                <input
                  required
                  disabled={isPending}
                  value={form.displayName}
                  onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Company
                <input
                  disabled={isPending}
                  value={form.companyName}
                  onChange={(e) => setForm((f) => ({ ...f, companyName: e.target.value }))}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Email
                <input
                  type="email"
                  disabled={isPending}
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Phone
                <input
                  disabled={isPending}
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Telegram username
                <input
                  disabled={isPending}
                  value={form.telegramUsername}
                  onChange={(e) => setForm((f) => ({ ...f, telegramUsername: e.target.value }))}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Address
                <input
                  disabled={isPending}
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  className="field-input text-sm"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Notes
              <textarea
                rows={2}
                disabled={isPending}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className="field-input text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => setShowEdit(false)}
                className="btn-secondary text-xs"
              >
                Cancel
              </button>
              <button type="submit" disabled={isPending} className="btn-primary text-xs">
                {isPending ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {errorMsg ? (
        <AlertBanner tone="error" title="Action failed">
          {errorMsg}
        </AlertBanner>
      ) : null}

      {successMsg ? (
        <AlertBanner tone="success" title={successMsg} />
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
      <ConfirmDialog
        open={confirmArchiveOpen}
        title="Archive customer?"
        description="Archived customers cannot receive new sales until restored. Subscription and payment history will be preserved."
        confirmLabel="Archive customer"
        cancelLabel="Cancel"
        isDanger
        isPending={isPending}
        onConfirm={executeToggleArchive}
        onCancel={() => setConfirmArchiveOpen(false)}
      />
    </div>
  );
}
