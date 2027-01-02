"use client";

import { AlertTriangle, Boxes, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  createInventoryItemAction,
  recordStockMovementAction,
} from "@/modules/inventory/actions";

export function InventoryClient({
  items,
  movements,
  lowStockCount,
  products,
  canCreate,
  canAdjust,
}: {
  items: Array<{
    id: string;
    productName: string;
    sku: string;
    name: string;
    unit: string;
    quantityOnHand: number;
    lowStockThreshold: number;
    status: string;
    updatedAt: string;
  }>;
  movements: Array<{
    id: string;
    itemName: string;
    sku: string;
    movementType: string;
    quantityDelta: number;
    balanceAfter: number;
    reason: string;
    createdAt: string;
  }>;
  lowStockCount: number;
  products: Array<{ id: string; name: string }>;
  canCreate: boolean;
  canAdjust: boolean;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [initialQuantity, setInitialQuantity] = useState("0");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");

  const [moveItemId, setMoveItemId] = useState(items[0]?.id ?? "");
  const [movementType, setMovementType] = useState<
    "receive" | "issue" | "adjust" | "return"
  >("receive");
  const [moveQty, setMoveQty] = useState("1");
  const [moveReason, setMoveReason] = useState("");

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createInventoryItemAction({
        productId,
        sku,
        name,
        unit,
        initialQuantity: Number(initialQuantity) || 0,
        lowStockThreshold: Number(lowStockThreshold) || 0,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setSku("");
      setName("");
      setInitialQuantity("0");
      setShowCreate(false);
      router.refresh();
    });
  }

  function handleMove(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await recordStockMovementAction({
        inventoryItemId: moveItemId,
        movementType,
        quantity: Number(moveQty),
        reason: moveReason,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setMoveQty("1");
      setMoveReason("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight">
            Physical Inventory
          </h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Track physical membership kits, access cards, and stock movements.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="btn-primary text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showCreate ? "Close form" : "Add stock item"}
          </button>
        ) : null}
      </div>

      {lowStockCount > 0 ? (
        <div
          className="surface-card flex items-center gap-3 px-4 py-3 text-sm"
          style={{
            backgroundColor: "var(--status-warn-bg)",
            color: "var(--status-warn-fg)",
            borderColor: "color-mix(in srgb, var(--status-warn-fg) 25%, transparent)",
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>{lowStockCount} item(s)</strong> are low on stock or out of
            stock.
          </span>
        </div>
      ) : null}

      {errorMsg ? (
        <AlertBanner tone="error" title="Inventory action failed">
          {errorMsg}
        </AlertBanner>
      ) : null}

      {showCreate && canCreate ? (
        <section className="surface-card p-6">
          <h2 className="m-0 mb-4 text-base font-bold">Register stock item</h2>
          {products.length === 0 ? (
            <p className="m-0 text-sm" style={{ color: "var(--text-secondary)" }}>
              Create a product first in{" "}
              <Link href="/products" style={{ color: "var(--accent-blue)" }}>
                Products
              </Link>
              .
            </p>
          ) : (
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                SKU *
                <input
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="CARD-001"
                  className="field-input font-mono"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Item name *
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Membership Access Card"
                  className="field-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Unit
                <input
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="field-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Opening quantity
                <input
                  type="number"
                  min={0}
                  value={initialQuantity}
                  onChange={(e) => setInitialQuantity(e.target.value)}
                  className="field-input tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Low-stock threshold
                <input
                  type="number"
                  min={0}
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="field-input tabular-nums"
                />
              </label>
              <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={isPending} className="btn-primary">
                  Save item
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}

      {canAdjust && items.length > 0 ? (
        <section className="surface-card p-5">
          <h2 className="m-0 mb-3 text-base font-bold">Record stock movement</h2>
          <form onSubmit={handleMove} className="grid gap-3 sm:grid-cols-12">
            <select
              required
              value={moveItemId}
              onChange={(e) => setMoveItemId(e.target.value)}
              className="field-input text-sm sm:col-span-4"
              aria-label="Inventory item"
            >
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} ({it.quantityOnHand} {it.unit})
                </option>
              ))}
            </select>
            <select
              value={movementType}
              onChange={(e) =>
                setMovementType(
                  e.target.value as "receive" | "issue" | "adjust" | "return",
                )
              }
              className="field-input text-sm sm:col-span-2"
              aria-label="Movement type"
            >
              <option value="receive">Receive (+)</option>
              <option value="issue">Issue (-)</option>
              <option value="return">Return (+)</option>
              <option value="adjust">Adjust (+/-)</option>
            </select>
            <input
              type="number"
              required
              min={movementType === "adjust" ? undefined : 1}
              placeholder={movementType === "adjust" ? "e.g. -2 or +5" : "Qty"}
              value={moveQty}
              onChange={(e) => setMoveQty(e.target.value)}
              className="field-input text-sm tabular-nums sm:col-span-2"
              aria-label="Quantity"
            />
            <input
              required
              value={moveReason}
              onChange={(e) => setMoveReason(e.target.value)}
              placeholder="Reason"
              aria-label="Movement reason"
              className="field-input text-sm sm:col-span-2"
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
        <h2 className="m-0 text-base font-bold">Stock items</h2>
        {items.length === 0 ? (
          <div className="surface-card flex items-center gap-4 p-6">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-muted)",
              }}
            >
              <Boxes className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="m-0 text-sm font-semibold">No physical stock items</p>
              <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                Add items linked to physical subscription products to track stock
                quantities and movements.
              </p>
            </div>
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Product</th>
                  <th scope="col">Status</th>
                  <th scope="col">On hand</th>
                  <th scope="col">Threshold</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <th scope="row" className="font-normal">
                      <div className="font-semibold">{it.name}</div>
                      <div className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                        {it.sku}
                      </div>
                    </th>
                    <td className="text-xs">{it.productName}</td>
                    <td>
                      <StatusBadge status={it.status} />
                    </td>
                    <td className="font-mono text-sm font-bold tabular-nums">
                      {it.quantityOnHand} {it.unit}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {it.lowStockThreshold}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {it.updatedAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-bold">Stock movement ledger</h2>
        {movements.length === 0 ? (
          <div className="surface-card p-5 text-sm" style={{ color: "var(--text-secondary)" }}>
            No stock movements recorded yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Type</th>
                  <th scope="col">Delta</th>
                  <th scope="col">Balance</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id}>
                    <th scope="row" className="font-normal">
                      <span className="font-medium">{m.itemName}</span>{" "}
                      <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                        ({m.sku})
                      </span>
                    </th>
                    <td className="text-xs capitalize">{m.movementType}</td>
                    <td
                      className="font-mono text-xs font-bold tabular-nums"
                      style={{
                        color:
                          m.quantityDelta > 0
                            ? "var(--status-ok-fg)"
                            : "var(--status-danger-fg)",
                      }}
                    >
                      {m.quantityDelta > 0
                        ? `+${m.quantityDelta}`
                        : m.quantityDelta}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {m.balanceAfter}
                    </td>
                    <td className="text-xs">{m.reason}</td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {m.createdAt}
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
