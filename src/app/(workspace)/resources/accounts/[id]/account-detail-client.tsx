"use client";

import { Eye, EyeOff, Lock, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  allocateSeatAction,
  releaseAllocationAction,
  revealCredentialsAction,
} from "@/modules/resources/actions";

export function AccountDetailClient({
  account,
  allocations,
  allocatableSubscriptions,
  canAllocate,
  canViewCredentials,
}: {
  account: {
    id: string;
    label: string;
    accountIdentifier: string;
    productName: string;
    planName: string | null;
    providerName: string | null;
    status: string;
    seatCapacity: number;
    occupiedSeats: number;
    hasCredentials: boolean;
    purchaseCostDisplay: string | null;
    purchasedAt: string | null;
    expiresAt: string | null;
    notes: string | null;
  };
  allocations: Array<{
    id: string;
    status: string;
    seatLabel: string | null;
    startsAt: string;
    endsAt: string | null;
    releasedAt: string | null;
    releaseReason: string | null;
    subscriptionId: string;
    subscriptionStatus: string;
    customerName: string;
  }>;
  allocatableSubscriptions: Array<{
    id: string;
    status: string;
    customerName: string;
    productName: string;
    planName: string;
  }>;
  canAllocate: boolean;
  canViewCredentials: boolean;
}) {
  const router = useRouter();
  const [subscriptionId, setSubscriptionId] = useState(
    allocatableSubscriptions[0]?.id ?? "",
  );
  const [seatLabel, setSeatLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [releaseTargetId, setReleaseTargetId] = useState<string | null>(null);
  const [releaseReason, setReleaseReason] = useState("Seat released by operator");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const availableSeats = Math.max(0, account.seatCapacity - account.occupiedSeats);

  function handleAllocate(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await allocateSeatAction({
        digitalAccountId: account.id,
        subscriptionId,
        seatLabel: seatLabel || null,
        notes: notes || null,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setSeatLabel("");
      setNotes("");
      router.refresh();
    });
  }

  function executeRelease() {
    if (!releaseTargetId) return;
    const id = releaseTargetId;
    setReleaseTargetId(null);
    setErrorMsg(null);
    startTransition(async () => {
      const res = await releaseAllocationAction({
        allocationId: id,
        digitalAccountId: account.id,
        reason: releaseReason.trim() || "Seat released by operator",
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setReleaseReason("Seat released by operator");
      router.refresh();
    });
  }

  function handleReveal() {
    if (revealedSecret !== null) {
      setRevealedSecret(null);
      return;
    }
    setErrorMsg(null);
    startTransition(async () => {
      const res = await revealCredentialsAction(account.id);
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setRevealedSecret(res.data.plaintext);
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/resources/accounts"
            className="text-xs font-semibold no-underline hover:underline"
            style={{ color: "var(--accent-blue)" }}
          >
            Back to Digital Accounts
          </Link>
          <h1 className="m-0 mt-1 text-2xl font-bold tracking-tight">
            {account.label}
          </h1>
          <p className="m-0 mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            {account.accountIdentifier}, {account.productName}
            {account.planName ? ` (${account.planName})` : ""}
          </p>
        </div>
        <StatusBadge status={account.status} />
      </div>

      {errorMsg ? (
        <AlertBanner tone="error" title="Action failed">
          {errorMsg}
        </AlertBanner>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Seat capacity
          </p>
          <p className="m-0 mt-2 text-2xl font-bold tabular-nums">
            {account.occupiedSeats} / {account.seatCapacity}
          </p>
          <p className="m-0 mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            {availableSeats} seats available
          </p>
        </div>

        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Provider
          </p>
          <p className="m-0 mt-2 text-lg font-bold">
            {account.providerName ?? "Not set"}
          </p>
        </div>

        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Acquisition cost
          </p>
          <p className="m-0 mt-2 text-lg font-bold tabular-nums">
            {account.purchaseCostDisplay ?? "Not recorded"}
          </p>
          <p className="m-0 mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            Purchased: {account.purchasedAt ?? "—"}
          </p>
        </div>

        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Upstream expiry
          </p>
          <p className="m-0 mt-2 font-mono text-lg font-bold tabular-nums">
            {account.expiresAt ?? "—"}
          </p>
        </div>
      </div>

      {/* Credential Vault (Permission-Gated & Audited) */}
      <section className="surface-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <div>
              <h2 className="m-0 text-sm font-bold">Encrypted credentials</h2>
              <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
                {account.hasCredentials
                  ? "Stored with AES-256-GCM. Every reveal is recorded in Activity Logs."
                  : "No credentials stored for this account."}
              </p>
            </div>
          </div>
          {account.hasCredentials && canViewCredentials ? (
            <button
              type="button"
              disabled={isPending}
              onClick={handleReveal}
              className="btn-secondary text-xs"
            >
              {revealedSecret !== null ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Hide credentials
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Reveal credentials
                </>
              )}
            </button>
          ) : null}
        </div>
        {revealedSecret !== null ? (
          <pre
            className="surface-card-soft mt-3 overflow-x-auto p-3 font-mono text-xs"
            style={{ color: "var(--text-primary)" }}
          >
            {revealedSecret}
          </pre>
        ) : null}
      </section>

      {/* Allocate Seat Form */}
      {canAllocate && availableSeats > 0 ? (
        <section className="surface-card p-5">
          <h2 className="m-0 mb-3 text-base font-bold">Allocate seat to subscription</h2>
          {allocatableSubscriptions.length === 0 ? (
            <p className="m-0 text-sm" style={{ color: "var(--text-secondary)" }}>
              No active or pending subscriptions available to allocate.
            </p>
          ) : (
            <form onSubmit={handleAllocate} className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <select
                  required
                  value={subscriptionId}
                  onChange={(e) => setSubscriptionId(e.target.value)}
                  className="field-input text-sm"
                  aria-label="Subscription"
                >
                  {allocatableSubscriptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.customerName} — {s.productName} ({s.planName}, {s.status})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <input
                  value={seatLabel}
                  onChange={(e) => setSeatLabel(e.target.value)}
                  placeholder="Seat / profile label"
                  aria-label="Seat or profile label"
                  className="field-input text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Note"
                  aria-label="Allocation note"
                  className="field-input text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="btn-primary w-full text-sm"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Allocate
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}

      {/* Allocation History Table */}
      <section className="space-y-3">
        <h2 className="m-0 text-base font-bold">Allocation history</h2>
        {allocations.length === 0 ? (
          <div className="surface-card p-5 text-sm" style={{ color: "var(--text-secondary)" }}>
            No seats have been allocated on this account yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Seat</th>
                  <th scope="col">Status</th>
                  <th scope="col">Start</th>
                  <th scope="col">End / Released</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {allocations.map((al) => (
                  <tr key={al.id}>
                    <th scope="row" className="font-normal">
                      <Link
                        href={`/subscriptions/${al.subscriptionId}`}
                        className="font-semibold no-underline hover:underline"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {al.customerName}
                      </Link>
                      <div className="text-xs capitalize" style={{ color: "var(--text-muted)" }}>
                        Sub: {al.subscriptionStatus.replace("_", " ")}
                      </div>
                    </th>
                    <td className="text-xs">{al.seatLabel ?? "—"}</td>
                    <td>
                      <StatusBadge status={al.status} />
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {al.startsAt}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {al.releasedAt ?? al.endsAt ?? "—"}
                    </td>
                    <td>
                      {al.status === "active" && canAllocate ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            setReleaseTargetId(al.id);
                            setReleaseReason("Seat released by operator");
                          }}
                          className="btn-secondary px-2.5 py-1 text-xs"
                          style={{ minBlockSize: "2rem" }}
                        >
                          Release
                        </button>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {al.releaseReason ?? "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ConfirmDialog
        open={Boolean(releaseTargetId)}
        title="Release allocated seat?"
        description="This will free up the seat on this digital account so it can be allocated to another subscription."
        confirmLabel="Release seat"
        cancelLabel="Cancel"
        isDanger
        isPending={isPending}
        onConfirm={executeRelease}
        onCancel={() => setReleaseTargetId(null)}
      />
    </div>
  );
}
