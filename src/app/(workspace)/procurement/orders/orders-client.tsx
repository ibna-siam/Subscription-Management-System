"use client";

import { Plus, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { createPurchaseOrderAction } from "@/modules/procurement/actions";

export function OrdersClient({
  orders,
  suppliers,
  products,
  canCreate,
  baseCurrency,
}: {
  orders: Array<{
    id: string;
    poNumber: string;
    supplierName: string;
    status: string;
    currency: string;
    totalDisplay: string;
    paidDisplay: string;
    outstandingDisplay: string;
    itemCount: number;
    orderedAt: string;
  }>;
  suppliers: Array<{ id: string; name: string; defaultCurrency: string | null }>;
  products: Array<{ id: string; name: string }>;
  canCreate: boolean;
  baseCurrency: string;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [poNumber, setPoNumber] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [itemType, setItemType] = useState<
    "physical_stock" | "digital_account" | "service"
  >("digital_account");
  const [description, setDescription] = useState("");
  const [quantityOrdered, setQuantityOrdered] = useState("1");
  const [seatCapacityPerUnit, setSeatCapacityPerUnit] = useState("1");
  const [unitCostMajor, setUnitCostMajor] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createPurchaseOrderAction({
        supplierId,
        poNumber,
        currency,
        items: [
          {
            productId,
            itemType,
            description,
            quantityOrdered: Number(quantityOrdered) || 1,
            seatCapacityPerUnit: Number(seatCapacityPerUnit) || 1,
            unitCostMajor,
          },
        ],
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setShowCreate(false);
      router.push(`/procurement/orders/${res.data.id}`);
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight">
            Purchase Orders
          </h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Procure digital accounts or physical stock and track supplier
            payables separately from customer receivables.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="btn-primary text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showCreate ? "Close form" : "New purchase order"}
          </button>
        ) : null}
      </div>

      {showCreate && canCreate ? (
        <section className="surface-card p-6">
          <h2 className="m-0 mb-4 text-base font-bold">Create purchase order</h2>
          {errorMsg ? (
            <div className="mb-4">
              <AlertBanner tone="error" title="Could not create PO">
                {errorMsg}
              </AlertBanner>
            </div>
          ) : null}
          {suppliers.length === 0 || products.length === 0 ? (
            <p className="m-0 text-sm" style={{ color: "var(--text-secondary)" }}>
              Ensure at least one supplier and one product exist before creating
              a purchase order.
            </p>
          ) : (
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Supplier *
                <select
                  required
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="field-input"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                PO Number *
                <input
                  required
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="PO-2027-001"
                  className="field-input font-mono"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Currency *
                <input
                  required
                  maxLength={3}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  className="field-input font-mono uppercase"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Product *
                <select
                  required
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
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
                Line item type
                <select
                  value={itemType}
                  onChange={(e) =>
                    setItemType(
                      e.target.value as
                        | "physical_stock"
                        | "digital_account"
                        | "service",
                    )
                  }
                  className="field-input"
                >
                  <option value="digital_account">Digital account</option>
                  <option value="physical_stock">Physical stock</option>
                  <option value="service">Service</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Item description *
                <input
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="field-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Quantity *
                <input
                  type="number"
                  min={1}
                  required
                  value={quantityOrdered}
                  onChange={(e) => setQuantityOrdered(e.target.value)}
                  className="field-input tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Unit cost ({currency}) *
                <input
                  required
                  value={unitCostMajor}
                  onChange={(e) => setUnitCostMajor(e.target.value)}
                  placeholder="0.00"
                  className="field-input tabular-nums"
                />
              </label>
              {itemType === "digital_account" ? (
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Seats per account
                  <input
                    type="number"
                    min={1}
                    value={seatCapacityPerUnit}
                    onChange={(e) => setSeatCapacityPerUnit(e.target.value)}
                    className="field-input tabular-nums"
                  />
                </label>
              ) : null}
              <div className="flex items-end justify-end gap-2 sm:col-span-2 lg:col-span-3">
                <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={isPending} className="btn-primary">
                  Create PO
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}

      {orders.length === 0 ? (
        <div className="surface-card flex items-center gap-4 p-6">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-muted)" }}
          >
            <ShoppingCart className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="m-0 text-sm font-semibold">No purchase orders yet</p>
            <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
              Create a purchase order to receive stock or digital accounts and
              track supplier payments.
            </p>
          </div>
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">PO Number</th>
                <th scope="col">Supplier</th>
                <th scope="col">Status</th>
                <th scope="col">Total</th>
                <th scope="col">Paid</th>
                <th scope="col">Outstanding</th>
                <th scope="col">Ordered</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <th scope="row" className="font-normal">
                    <Link
                      href={`/procurement/orders/${o.id}`}
                      className="font-mono font-semibold no-underline hover:underline"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {o.poNumber}
                    </Link>
                  </th>
                  <td className="text-sm">{o.supplierName}</td>
                  <td>
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {o.totalDisplay}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {o.paidDisplay}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs font-bold tabular-nums">
                    {o.outstandingDisplay}
                  </td>
                  <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {o.orderedAt}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
