"use client";

import { KeyRound, Lock, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { createDigitalAccountAction } from "@/modules/resources/actions";

interface AccountRow {
  id: string;
  label: string;
  accountIdentifier: string;
  providerName: string | null;
  productName: string;
  planName: string | null;
  status: string;
  seatCapacity: number;
  occupiedSeats: number;
  hasCredentials: boolean;
  expiresAt: string | null;
}

export function AccountsClient({
  accounts,
  products,
  plans,
  canCreate,
  vaultConfigured,
  initialSearch,
  initialStatus,
  baseCurrency,
  financialAccounts = [],
}: {
  accounts: AccountRow[];
  products: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string; productId: string }>;
  canCreate: boolean;
  vaultConfigured: boolean;
  initialSearch: string;
  initialStatus: string;
  baseCurrency: string;
  financialAccounts?: Array<{ id: string; currency: string; label: string }>;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(initialStatus);

  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [planId, setPlanId] = useState("");
  const [label, setLabel] = useState("");
  const [accountIdentifier, setAccountIdentifier] = useState("");
  const [providerName, setProviderName] = useState("");
  const [seatCapacity, setSeatCapacity] = useState("1");
  const [purchaseCostMajor, setPurchaseCostMajor] = useState("");
  const [financialAccountId, setFinancialAccountId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [credentialsPlaintext, setCredentialsPlaintext] = useState("");
  const [notes, setNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const matchingPlans = plans.filter((p) => p.productId === productId);

  function handleFilterSubmit(e: FormEvent) {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (search.trim()) qs.set("q", search.trim());
    if (statusFilter) qs.set("status", statusFilter);
    router.push(`/resources/accounts${qs.toString() ? `?${qs.toString()}` : ""}`);
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createDigitalAccountAction({
        productId,
        planId: planId || null,
        label,
        accountIdentifier,
        providerName: providerName || null,
        seatCapacity: Number(seatCapacity) || 1,
        purchaseCostMajor: purchaseCostMajor || null,
        purchaseCurrency: purchaseCostMajor ? baseCurrency : null,
        financialAccountId: financialAccountId || null,
        expiresAt: expiresAt || null,
        credentialsPlaintext: credentialsPlaintext || null,
        notes: notes || null,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setLabel("");
      setAccountIdentifier("");
      setProviderName("");
      setSeatCapacity("1");
      setPurchaseCostMajor("");
      setFinancialAccountId("");
      setExpiresAt("");
      setCredentialsPlaintext("");
      setNotes("");
      setShowCreate(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight">
            Digital Accounts
          </h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Manage single-user and multi-seat subscription accounts, capacities,
            and encrypted credentials.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="btn-primary text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showCreate ? "Close form" : "Register account"}
          </button>
        ) : null}
      </div>

      {!vaultConfigured ? (
        <AlertBanner tone="warning" title="Credential vault key not configured">
          Set <code className="font-mono text-xs">RESOURCE_ENCRYPTION_KEY</code>{" "}
          (32-byte key) in your server environment to store or reveal encrypted
          account login credentials. Accounts without stored credentials can be
          managed normally.
        </AlertBanner>
      ) : null}

      {showCreate && canCreate ? (
        <section className="surface-card p-6">
          <h2 className="m-0 mb-4 text-base font-bold">
            Register digital subscription account
          </h2>
          {errorMsg ? (
            <div className="mb-4">
              <AlertBanner tone="error" title="Could not register account">
                {errorMsg}
              </AlertBanner>
            </div>
          ) : null}
          {products.length === 0 ? (
            <p className="m-0 text-sm" style={{ color: "var(--text-secondary)" }}>
              Create a product first in{" "}
              <Link href="/products" style={{ color: "var(--accent-blue)" }}>
                Products
              </Link>{" "}
              before registering digital accounts.
            </p>
          ) : (
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Product *
                  <select
                    required
                    value={productId}
                    onChange={(e) => {
                      setProductId(e.target.value);
                      setPlanId("");
                    }}
                    className="field-input"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Plan (optional)
                  <select
                    value={planId}
                    onChange={(e) => setPlanId(e.target.value)}
                    className="field-input"
                  >
                    <option value="">Any plan under product</option>
                    {matchingPlans.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Label *
                  <input
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Family Pool #01"
                    className="field-input"
                  />
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Account identifier *
                  <input
                    required
                    value={accountIdentifier}
                    onChange={(e) => setAccountIdentifier(e.target.value)}
                    placeholder="e.g. pool01@provider.com"
                    className="field-input"
                  />
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Provider name
                  <input
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    placeholder="e.g. Netflix, OpenAI, Adobe"
                    className="field-input"
                  />
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Seat capacity *
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={seatCapacity}
                    onChange={(e) => setSeatCapacity(e.target.value)}
                    className="field-input tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Purchase cost ({baseCurrency})
                  <input
                    value={purchaseCostMajor}
                    onChange={(e) => setPurchaseCostMajor(e.target.value)}
                    placeholder="Optional"
                    className="field-input tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Paid from account
                  <select
                    value={financialAccountId}
                    onChange={(e) => setFinancialAccountId(e.target.value)}
                    disabled={!purchaseCostMajor}
                    className="field-input text-xs"
                  >
                    <option value="">No account selected</option>
                    {financialAccounts
                      .filter((a) => a.currency === baseCurrency)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-medium">
                  Upstream expiry date
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="field-input"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-sm font-medium">
                Encrypted login credentials (optional, AES-256-GCM)
                <textarea
                  rows={2}
                  disabled={!vaultConfigured}
                  value={credentialsPlaintext}
                  onChange={(e) => setCredentialsPlaintext(e.target.value)}
                  placeholder={
                    vaultConfigured
                      ? "Encrypted before saving; never returned in lists or logs."
                      : "Configure RESOURCE_ENCRYPTION_KEY to enable."
                  }
                  className="field-input font-mono text-xs"
                />
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium">
                Operational notes
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="field-input"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={isPending} className="btn-primary">
                  {isPending ? "Saving..." : "Save account"}
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}

      <form
        onSubmit={handleFilterSubmit}
        className="surface-card flex flex-wrap items-center gap-3 p-3.5"
      >
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: "var(--text-muted)" }}
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search accounts by label, email, or provider..."
            aria-label="Search digital accounts"
            className="field-input pl-9 text-sm"
            style={{ minBlockSize: "2.375rem" }}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="field-input w-48 text-sm"
          style={{ minBlockSize: "2.375rem" }}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="available">Available</option>
          <option value="partially_allocated">Partially allocated</option>
          <option value="fully_allocated">Fully allocated</option>
          <option value="suspended">Suspended</option>
          <option value="expired">Expired</option>
          <option value="archived">Archived</option>
        </select>
        <button type="submit" className="btn-secondary text-sm">
          Apply
        </button>
      </form>

      {accounts.length === 0 ? (
        <div className="surface-card flex items-center gap-4 p-6">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-muted)",
            }}
          >
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="m-0 text-sm font-semibold">
              No digital accounts registered
            </p>
            <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
              Register single-user or multi-seat accounts to track seat capacity
              and allocate them to customer subscriptions.
            </p>
          </div>
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Product</th>
                <th scope="col">Status</th>
                <th scope="col">Capacity</th>
                <th scope="col">Vault</th>
                <th scope="col">Expires</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((acc) => {
                const pct =
                  acc.seatCapacity > 0
                    ? Math.round((acc.occupiedSeats / acc.seatCapacity) * 100)
                    : 0;
                return (
                  <tr key={acc.id}>
                    <th scope="row" className="font-normal">
                      <Link
                        href={`/resources/accounts/${acc.id}`}
                        className="font-semibold no-underline hover:underline"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {acc.label}
                      </Link>
                      <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {acc.accountIdentifier}
                      </div>
                    </th>
                    <td className="text-xs">
                      {acc.productName}
                      {acc.planName ? ` (${acc.planName})` : ""}
                    </td>
                    <td>
                      <StatusBadge status={acc.status} />
                    </td>
                    <td className="tabular-nums">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        <span
                          className="h-2 w-16 overflow-hidden rounded-full"
                          style={{ backgroundColor: "var(--bg-subtle)" }}
                        >
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor:
                                pct >= 100 ? "var(--accent-blue)" : "var(--accent)",
                            }}
                          />
                        </span>
                        <span>
                          {acc.occupiedSeats}/{acc.seatCapacity}
                        </span>
                      </div>
                    </td>
                    <td>
                      {acc.hasCredentials ? (
                        <span
                          className="inline-flex items-center gap-1 text-xs font-medium"
                          style={{ color: "var(--accent)" }}
                        >
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Encrypted
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          None
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {acc.expiresAt ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
