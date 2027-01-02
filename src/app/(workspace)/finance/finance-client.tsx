"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  adjustAccountBalanceAction,
  createFinancialAccountAction,
  recordExpenseAction,
  transferBetweenAccountsAction,
  voidExpenseAction,
} from "@/modules/finance/actions";

export interface FinanceAccountView {
  id: string;
  name: string;
  accountType: string;
  institutionName: string | null;
  currency: string;
  openingBalanceDisplay?: string;
  moneyInDisplay?: string;
  moneyOutDisplay?: string;
  currentBalanceDisplay: string;
  status: string;
}

export interface FinanceExpenseView {
  id: string;
  expenseNumber: string;
  description: string;
  categoryName: string;
  status: string;
  currency: string;
  amountDisplay: string;
  paidDisplay: string;
  expenseDate: string;
}

export function FinanceClient({
  organizationId,
  baseCurrency,
  accounts,
  categories,
  expenses,
  canManageAccounts,
  canRecordExpense,
  canTransfer,
  canVoid,
}: {
  organizationId: string;
  baseCurrency: string;
  accounts: FinanceAccountView[];
  categories: Array<{ id: string; name: string }>;
  expenses: FinanceExpenseView[];
  canManageAccounts: boolean;
  canRecordExpense: boolean;
  canTransfer: boolean;
  canVoid: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);

  // Collapsible form toggles for cleaner layout
  const [showAddAccount, setShowAddAccount] = useState(accounts.length === 0);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showRecordExpense, setShowRecordExpense] = useState(false);

  // Create Account form state
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<"cash" | "bank" | "mfs" | "other">("bank");
  const [accInst, setAccInst] = useState("");
  const [accCurrency, setAccCurrency] = useState(baseCurrency);
  const [accOpening, setAccOpening] = useState("0");

  // Transfer form state
  const activeAccounts = accounts.filter((a) => a.status === "active");
  const [fromId, setFromId] = useState(activeAccounts[0]?.id ?? "");
  const [toId, setToId] = useState(activeAccounts[1]?.id ?? "");
  const [txAmount, setTxAmount] = useState("");
  const [txDesc, setTxDesc] = useState("");

  // Expense form state
  const [expCatId, setExpCatId] = useState(categories[0]?.id ?? "");
  const [expDesc, setExpDesc] = useState("");
  const [expCurrency, setExpCurrency] = useState(baseCurrency);
  const [expAmount, setExpAmount] = useState("");
  const [expPaid, setExpPaid] = useState("");
  const [expAccId, setExpAccId] = useState("");
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Adjust Account Balance inline panel state (replaces browser window.prompt)
  const [adjustTarget, setAdjustTarget] = useState<{
    id: string;
    name: string;
    currency: string;
  } | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<"inflow" | "outflow">("inflow");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  // Void Expense inline panel state (replaces browser window.prompt)
  const [voidTarget, setVoidTarget] = useState<{ id: string; num: string } | null>(null);
  const [voidReason, setVoidReason] = useState("");

  function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createFinancialAccountAction({
        expectedOrganizationId: organizationId,
        name: accName,
        accountType: accType,
        institutionName: accInst || undefined,
        currency: accCurrency,
        openingBalanceMajor: accOpening || "0",
      });
      if (!res.ok) {
        setFeedback({ tone: "error", title: "Could not create account", detail: res.error.message });
        return;
      }
      setAccName("");
      setAccInst("");
      setAccOpening("0");
      setShowAddAccount(false);
      setFeedback({ tone: "success", title: "Financial account created" });
      router.refresh();
    });
  }

  function handleTransfer(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await transferBetweenAccountsAction({
        expectedOrganizationId: organizationId,
        fromAccountId: fromId,
        toAccountId: toId,
        amountMajor: txAmount,
        description: txDesc,
      });
      if (!res.ok) {
        setFeedback({ tone: "error", title: "Transfer failed", detail: res.error.message });
        return;
      }
      setTxAmount("");
      setTxDesc("");
      setShowTransfer(false);
      setFeedback({ tone: "success", title: "Internal transfer recorded (excluded from P&L)" });
      router.refresh();
    });
  }

  function handleRecordExpense(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await recordExpenseAction({
        expectedOrganizationId: organizationId,
        categoryId: expCatId,
        financialAccountId: expAccId || undefined,
        description: expDesc,
        currency: expCurrency,
        amountMajor: expAmount,
        paidMajor: expPaid || "0",
        expenseDate: expDate,
      });
      if (!res.ok) {
        setFeedback({ tone: "error", title: "Expense failed", detail: res.error.message });
        return;
      }
      setExpDesc("");
      setExpAmount("");
      setExpPaid("");
      setShowRecordExpense(false);
      setFeedback({ tone: "success", title: `Expense ${res.data.expenseNumber} recorded` });
      router.refresh();
    });
  }

  function openAdjustPanel(account: { id: string; name: string; currency: string }) {
    setFeedback(null);
    setAdjustTarget(account);
    setAdjustDirection("inflow");
    setAdjustAmount("");
    setAdjustReason("");
  }

  function handleAdjustSubmit(e: FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    if (!adjustAmount.trim() || adjustReason.trim().length < 3) {
      setFeedback({
        tone: "error",
        title: "Invalid adjustment",
        detail: "Enter a positive amount and a reason (at least 3 characters).",
      });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const res = await adjustAccountBalanceAction({
        expectedOrganizationId: organizationId,
        accountId: adjustTarget.id,
        direction: adjustDirection,
        amountMajor: adjustAmount.trim(),
        reason: adjustReason.trim(),
      });
      if (!res.ok) {
        setFeedback({ tone: "error", title: "Adjustment failed", detail: res.error.message });
        return;
      }
      setAdjustTarget(null);
      setAdjustAmount("");
      setAdjustReason("");
      setFeedback({ tone: "success", title: "Account balance adjusted" });
      router.refresh();
    });
  }

  function handleVoidSubmit(e: FormEvent) {
    e.preventDefault();
    if (!voidTarget) return;
    if (voidReason.trim().length < 3) {
      setFeedback({
        tone: "error",
        title: "Reason required",
        detail: "Provide a clear reason (at least 3 characters) to void this expense.",
      });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const res = await voidExpenseAction({
        expectedOrganizationId: organizationId,
        expenseId: voidTarget.id,
        reason: voidReason.trim(),
      });
      if (!res.ok) {
        setFeedback({ tone: "error", title: "Void failed", detail: res.error.message });
        return;
      }
      const num = voidTarget.num;
      setVoidTarget(null);
      setVoidReason("");
      setFeedback({ tone: "success", title: `Expense ${num} voided & reversed` });
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}

      {/* Cash & Bank Accounts */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base font-bold">Cash, Bank &amp; MFS Accounts ({accounts.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            {canTransfer && activeAccounts.length >= 2 ? (
              <button
                type="button"
                onClick={() => {
                  setShowTransfer((prev) => !prev);
                  setShowAddAccount(false);
                }}
                className="btn-secondary min-h-8 px-3 py-1 text-xs"
              >
                {showTransfer ? "Close transfer" : "Transfer funds"}
              </button>
            ) : null}
            {canManageAccounts ? (
              <button
                type="button"
                onClick={() => {
                  setShowAddAccount((prev) => !prev);
                  setShowTransfer(false);
                }}
                className="btn-primary min-h-8 px-3 py-1 text-xs"
              >
                {showAddAccount ? "Cancel" : "+ Add account"}
              </button>
            ) : null}
          </div>
        </div>

        {showAddAccount && canManageAccounts ? (
          <form onSubmit={handleCreateAccount} className="surface-card space-y-4 p-5">
            <h3 className="m-0 text-sm font-bold">Add cash, bank, or MFS account</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Account name</label>
                <input required placeholder="e.g. bKash Merchant" value={accName} onChange={(e) => setAccName(e.target.value)} className="field-input w-full text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Account type</label>
                <select value={accType} onChange={(e) => setAccType(e.target.value as "cash" | "bank" | "mfs" | "other")} className="field-input w-full text-xs">
                  <option value="cash">Cash</option>
                  <option value="bank">Bank account</option>
                  <option value="mfs">MFS (bKash / Nagad)</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Institution (optional)</label>
                <input placeholder="e.g. BRAC Bank" value={accInst} onChange={(e) => setAccInst(e.target.value)} className="field-input w-full text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Currency</label>
                <input maxLength={3} placeholder="BDT" value={accCurrency} onChange={(e) => setAccCurrency(e.target.value.toUpperCase())} className="field-input w-full font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Opening balance</label>
                <input inputMode="decimal" placeholder="0.00" value={accOpening} onChange={(e) => setAccOpening(e.target.value)} className="field-input w-full font-mono text-xs" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              {accounts.length > 0 ? (
                <button type="button" disabled={isPending} onClick={() => setShowAddAccount(false)} className="btn-secondary min-h-8 px-3 py-1 text-xs">
                  Cancel
                </button>
              ) : null}
              <button type="submit" disabled={isPending} className="btn-primary min-h-8 px-4 py-1 text-xs">
                {isPending ? "Saving..." : "Create account"}
              </button>
            </div>
          </form>
        ) : null}

        {showTransfer && canTransfer && activeAccounts.length >= 2 ? (
          <form onSubmit={handleTransfer} className="surface-card space-y-4 p-5">
            <h3 className="m-0 text-sm font-bold">Internal transfer between accounts</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>From account</label>
                <select required value={fromId} onChange={(e) => setFromId(e.target.value)} className="field-input w-full text-xs">
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>To account</label>
                <select required value={toId} onChange={(e) => setToId(e.target.value)} className="field-input w-full text-xs">
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Amount</label>
                <input required inputMode="decimal" placeholder="0.00" value={txAmount} onChange={(e) => setTxAmount(e.target.value)} className="field-input w-full font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Description</label>
                <input required placeholder="e.g. Move to bKash" value={txDesc} onChange={(e) => setTxDesc(e.target.value)} className="field-input w-full text-xs" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={isPending} onClick={() => setShowTransfer(false)} className="btn-secondary min-h-8 px-3 py-1 text-xs">
                Cancel
              </button>
              <button type="submit" disabled={isPending} className="btn-primary min-h-8 px-4 py-1 text-xs">
                {isPending ? "Transferring..." : "Record transfer"}
              </button>
            </div>
          </form>
        ) : null}

        {accounts.length === 0 ? (
          <div className="surface-card p-6 text-sm" style={{ color: "var(--text-secondary)" }}>
            No financial accounts added yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Financial accounts">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Type</th>
                  <th scope="col">Institution</th>
                  <th scope="col">Opening</th>
                  <th scope="col">Money in</th>
                  <th scope="col">Money out</th>
                  <th scope="col">Balance</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <th scope="row" className="font-semibold">
                      <Link
                        href={`/finance/accounts/${a.id}`}
                        className="hover:underline"
                        style={{ color: "var(--accent-blue)" }}
                      >
                        {a.name}
                      </Link>
                    </th>
                    <td className="text-xs uppercase">{a.accountType}</td>
                    <td className="text-xs">{a.institutionName ?? "—"}</td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums" style={{ color: "var(--text-secondary)" }}>
                      {a.openingBalanceDisplay ?? "—"}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums" style={{ color: "var(--status-ok-fg)" }}>
                      {a.moneyInDisplay ?? "—"}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums" style={{ color: "var(--status-danger-fg)" }}>
                      {a.moneyOutDisplay ?? "—"}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs font-bold tabular-nums">{a.currentBalanceDisplay}</td>
                    <td><StatusBadge status={a.status} /></td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/finance/accounts/${a.id}`}
                          className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                        >
                          Ledger
                        </Link>
                        {canManageAccounts && a.status === "active" ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() =>
                              openAdjustPanel({
                                id: a.id,
                                name: a.name,
                                currency: a.currency,
                              })
                            }
                            className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                          >
                            Adjust
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {adjustTarget && canManageAccounts ? (
          <form onSubmit={handleAdjustSubmit} className="surface-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-bold">
                Adjust balance: {adjustTarget.name} ({adjustTarget.currency})
              </h3>
              <button
                type="button"
                disabled={isPending}
                onClick={() => setAdjustTarget(null)}
                className="btn-secondary min-h-7 px-2.5 py-1 text-xs"
              >
                Cancel
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Direction</label>
                <select
                  aria-label="Adjustment direction"
                  value={adjustDirection}
                  onChange={(e) => setAdjustDirection(e.target.value as "inflow" | "outflow")}
                  className="field-input w-full text-xs"
                >
                  <option value="inflow">Add funds (Inflow)</option>
                  <option value="outflow">Subtract funds (Outflow)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Amount ({adjustTarget.currency})</label>
                <input
                  required
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-label="Adjustment amount"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="field-input w-full font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Reason</label>
                <input
                  required
                  minLength={3}
                  placeholder="Required"
                  aria-label="Adjustment reason"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="field-input w-full text-xs"
                />
              </div>
              <div className="flex items-end">
                <button type="submit" disabled={isPending} className="btn-primary w-full text-xs">
                  {isPending ? "Saving..." : "Apply adjustment"}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </section>

      {/* Operating Expenses */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base font-bold">Operating Expenses ({expenses.length})</h2>
          {canRecordExpense ? (
            <button
              type="button"
              onClick={() => setShowRecordExpense((prev) => !prev)}
              className="btn-primary min-h-8 px-3 py-1 text-xs"
            >
              {showRecordExpense ? "Cancel" : "+ Record expense"}
            </button>
          ) : null}
        </div>
        {voidTarget && canVoid ? (
          <form onSubmit={handleVoidSubmit} className="surface-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-bold">Void expense {voidTarget.num}</h3>
              <button
                type="button"
                disabled={isPending}
                onClick={() => setVoidTarget(null)}
                className="btn-secondary min-h-7 px-2.5 py-1 text-xs"
              >
                Cancel
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <input
                required
                minLength={3}
                placeholder="Reason for voiding (required)"
                aria-label="Void reason"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="field-input text-xs sm:col-span-3"
              />
              <button type="submit" disabled={isPending} className="btn-danger text-xs">
                {isPending ? "Voiding..." : "Confirm void"}
              </button>
            </div>
          </form>
        ) : null}
        {showRecordExpense && canRecordExpense ? (
          <form onSubmit={handleRecordExpense} className="surface-card space-y-4 p-5">
            <h3 className="m-0 text-sm font-bold">Record operating expense</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Category</label>
                <select value={expCatId} onChange={(e) => setExpCatId(e.target.value)} className="field-input w-full text-xs">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 lg:col-span-2">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Description</label>
                <input required placeholder="e.g. Monthly fiber internet" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className="field-input w-full text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Expense date</label>
                <input required type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className="field-input w-full text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Currency</label>
                <input maxLength={3} placeholder="BDT" value={expCurrency} onChange={(e) => setExpCurrency(e.target.value.toUpperCase())} className="field-input w-full font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Total amount</label>
                <input required inputMode="decimal" placeholder="0.00" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="field-input w-full font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Paid now (0 = unpaid)</label>
                <input inputMode="decimal" placeholder="0.00" value={expPaid} onChange={(e) => setExpPaid(e.target.value)} className="field-input w-full font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Payment account</label>
                <select value={expAccId} onChange={(e) => setExpAccId(e.target.value)} className="field-input w-full text-xs">
                  <option value="">Unallocated</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={isPending} onClick={() => setShowRecordExpense(false)} className="btn-secondary min-h-8 px-3 py-1 text-xs">
                Cancel
              </button>
              <button type="submit" disabled={isPending} className="btn-primary min-h-8 px-4 py-1 text-xs">
                {isPending ? "Recording..." : "Record expense"}
              </button>
            </div>
          </form>
        ) : null}

        {expenses.length === 0 ? (
          <div className="surface-card p-6 text-sm" style={{ color: "var(--text-secondary)" }}>
            No operating expenses recorded for this period.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Operating expenses">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Expense #</th>
                  <th scope="col">Date</th>
                  <th scope="col">Category</th>
                  <th scope="col">Description</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Paid</th>
                  <th scope="col">Status</th>
                  {canVoid ? <th scope="col">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id}>
                    <th scope="row" className="font-mono text-xs">{e.expenseNumber}</th>
                    <td className="font-mono text-xs tabular-nums">{e.expenseDate}</td>
                    <td className="text-xs">{e.categoryName}</td>
                    <td className="text-xs">{e.description}</td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">{e.amountDisplay}</td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">{e.paidDisplay}</td>
                    <td><StatusBadge status={e.status} /></td>
                    {canVoid ? (
                      <td>
                        {e.status !== "voided" ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              setVoidTarget({ id: e.id, num: e.expenseNumber });
                              setVoidReason("");
                              setFeedback(null);
                            }}
                            className="btn-danger min-h-8 px-2.5 py-1 text-xs"
                          >
                            Void
                          </button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
