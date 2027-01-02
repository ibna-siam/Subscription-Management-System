"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  receivePurchaseOrderItemAction,
  recordSupplierPaymentAction,
} from "@/modules/procurement/actions";

export function OrderDetailClient({
  po,
  items,
  payments,
  financialAccounts = [],
  canReceive,
  canPay,
}: {
  po: {
    id: string;
    poNumber: string;
    supplierName: string;
    status: string;
    currency: string;
    totalDisplay: string;
    paidDisplay: string;
    outstandingMinor: string;
    outstandingDisplay: string;
  };
  items: Array<{
    id: string;
    productName: string;
    itemType: string;
    description: string;
    quantityOrdered: number;
    quantityReceived: number;
    unitCostDisplay: string;
  }>;
  payments: Array<{
    id: string;
    paymentMethod: string;
    paymentReference: string | null;
    amountDisplay: string;
    paidAt: string;
  }>;
  financialAccounts?: Array<{ id: string; label: string }>;
  canReceive: boolean;
  canPay: boolean;
}) {
  const router = useRouter();
  const [receiveQtyByItem, setReceiveQtyByItem] = useState<Record<string, string>>({});
  const [amountMajor, setAmountMajor] = useState("");
  const [financialAccountId, setFinancialAccountId] = useState(
    financialAccounts[0]?.id ?? "",
  );
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "bank_transfer" | "mfs" | "card" | "other"
  >("bank_transfer");
  const [paymentReference, setPaymentReference] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const hasOutstanding = BigInt(po.outstandingMinor) > 0n;

  function handleReceive(itemId: string, remaining: number) {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await receivePurchaseOrderItemAction({
        purchaseOrderId: po.id,
        itemId,
        quantityToReceive: remaining,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      router.refresh();
    });
  }

  function handlePayment(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await recordSupplierPaymentAction({
        purchaseOrderId: po.id,
        financialAccountId: financialAccountId || null,
        amountMajor,
        paymentMethod,
        paymentReference: paymentReference || null,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setAmountMajor("");
      setPaymentReference("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/procurement/orders"
            className="text-xs font-semibold no-underline hover:underline"
            style={{ color: "var(--accent-blue)" }}
          >
            Back to Purchase Orders
          </Link>
          <h1 className="m-0 mt-1 font-mono text-2xl font-bold tracking-tight">
            {po.poNumber}
          </h1>
          <p className="m-0 mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            Supplier: {po.supplierName}
          </p>
        </div>
        <StatusBadge status={po.status} />
      </div>

      {errorMsg ? (
        <AlertBanner tone="error" title="Action failed">
          {errorMsg}
        </AlertBanner>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            PO Total
          </p>
          <p className="m-0 mt-1.5 font-mono text-2xl font-bold tabular-nums">
            {po.totalDisplay}
          </p>
        </div>
        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Paid to supplier
          </p>
          <p className="m-0 mt-1.5 font-mono text-2xl font-bold tabular-nums">
            {po.paidDisplay}
          </p>
        </div>
        <div className="surface-card p-4">
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Outstanding payable
          </p>
          <p className="m-0 mt-1.5 font-mono text-2xl font-bold tabular-nums">
            {po.outstandingDisplay}
          </p>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-bold">Line items &amp; receiving</h2>
        <div className="table-scroll-region" tabIndex={0} role="region">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Description</th>
                <th scope="col">Product</th>
                <th scope="col">Type</th>
                <th scope="col">Unit cost</th>
                <th scope="col">Received</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const remaining = it.quantityOrdered - it.quantityReceived;
                return (
                  <tr key={it.id}>
                    <th scope="row" className="font-semibold">
                      {it.description}
                    </th>
                    <td className="text-xs">{it.productName}</td>
                    <td className="text-xs capitalize">
                      {it.itemType.replace("_", " ")}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {it.unitCostDisplay}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {it.quantityReceived} / {it.quantityOrdered}
                    </td>
                    <td>
                      {remaining > 0 && canReceive && po.status !== "canceled" ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={remaining}
                            aria-label={`Quantity to receive for ${it.description}`}
                            value={receiveQtyByItem[it.id] ?? String(remaining)}
                            onChange={(e) =>
                              setReceiveQtyByItem((prev) => ({
                                ...prev,
                                [it.id]: e.target.value,
                              }))
                            }
                            className="field-input w-16 px-2 py-1 text-xs tabular-nums"
                            style={{ minBlockSize: "2rem" }}
                          />
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              const parsedQty = Math.min(
                                remaining,
                                Math.max(
                                  1,
                                  Number(receiveQtyByItem[it.id] ?? remaining) || remaining,
                                ),
                              );
                              handleReceive(it.id, parsedQty);
                            }}
                            className="btn-secondary px-2.5 py-1 text-xs"
                            style={{ minBlockSize: "2rem" }}
                          >
                            {isPending ? "Receiving..." : "Receive"}
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          Complete
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {canPay && hasOutstanding ? (
        <section className="surface-card p-5">
          <h2 className="m-0 mb-3 text-base font-bold">Record supplier payment</h2>
          <form onSubmit={handlePayment} className="grid gap-3 sm:grid-cols-12">
            <input
              required
              value={amountMajor}
              onChange={(e) => setAmountMajor(e.target.value)}
              placeholder={`Amount (${po.currency})`}
              aria-label="Supplier payment amount"
              className="field-input text-sm tabular-nums sm:col-span-3"
            />
            <select
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(
                  e.target.value as
                    | "cash"
                    | "bank_transfer"
                    | "mfs"
                    | "card"
                    | "other",
                )
              }
              aria-label="Payment method"
              className="field-input text-sm sm:col-span-3"
            >
              <option value="bank_transfer">Bank transfer</option>
              <option value="cash">Cash</option>
              <option value="mfs">MFS</option>
              <option value="card">Card</option>
              <option value="other">Other</option>
            </select>
            <select
              value={financialAccountId}
              onChange={(e) => setFinancialAccountId(e.target.value)}
              aria-label="Paying account"
              className="field-input text-xs sm:col-span-4"
            >
              <option value="">No account selected</option>
              {financialAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
            <input
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="Reference"
              aria-label="Payment reference"
              className="field-input text-sm sm:col-span-4"
            />
            <button
              type="submit"
              disabled={isPending}
              className="btn-primary text-sm sm:col-span-2"
            >
              Record
            </button>
          </form>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="m-0 text-base font-bold">Supplier payment history</h2>
        {payments.length === 0 ? (
          <div className="surface-card p-5 text-sm" style={{ color: "var(--text-secondary)" }}>
            No supplier payments recorded for this PO yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Method</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono text-xs tabular-nums">{p.paidAt}</td>
                    <td className="text-xs capitalize">
                      {p.paymentMethod.replace("_", " ")}
                    </td>
                    <td className="font-mono text-xs">
                      {p.paymentReference ?? "—"}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {p.amountDisplay}
                    </td>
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
