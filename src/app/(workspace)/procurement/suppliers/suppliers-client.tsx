"use client";

import { Plus, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { createSupplierAction } from "@/modules/procurement/actions";

export function SuppliersClient({
  suppliers,
  canCreate,
  baseCurrency,
}: {
  suppliers: Array<{
    id: string;
    supplierCode: string;
    name: string;
    supplierType: string;
    status: string;
    contactName: string | null;
    email: string | null;
    phone: string | null;
    defaultCurrency: string | null;
  }>;
  canCreate: boolean;
  baseCurrency: string;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [supplierCode, setSupplierCode] = useState("");
  const [name, setName] = useState("");
  const [supplierType, setSupplierType] = useState<
    "digital_provider" | "physical_supplier" | "service_provider" | "other"
  >("digital_provider");
  const [contactName, setContactName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState(baseCurrency);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createSupplierAction({
        supplierCode,
        name,
        supplierType,
        contactName: contactName || null,
        email: email || null,
        phone: phone || null,
        defaultCurrency: defaultCurrency || null,
      });
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setSupplierCode("");
      setName("");
      setContactName("");
      setEmail("");
      setPhone("");
      setShowCreate(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight">Suppliers</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Manage digital subscription providers, physical stock vendors, and
            procurement contacts.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="btn-primary text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showCreate ? "Close form" : "Add supplier"}
          </button>
        ) : null}
      </div>

      {showCreate && canCreate ? (
        <section className="surface-card p-6">
          <h2 className="m-0 mb-4 text-base font-bold">New supplier</h2>
          {errorMsg ? (
            <div className="mb-4">
              <AlertBanner tone="error" title="Could not create supplier">
                {errorMsg}
              </AlertBanner>
            </div>
          ) : null}
          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Supplier code *
              <input
                required
                value={supplierCode}
                onChange={(e) => setSupplierCode(e.target.value)}
                placeholder="SUP-001"
                className="field-input font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Supplier name *
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Type
              <select
                value={supplierType}
                onChange={(e) =>
                  setSupplierType(
                    e.target.value as
                      | "digital_provider"
                      | "physical_supplier"
                      | "service_provider"
                      | "other",
                  )
                }
                className="field-input"
              >
                <option value="digital_provider">Digital provider</option>
                <option value="physical_supplier">Physical supplier</option>
                <option value="service_provider">Service provider</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Contact person
              <input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Default currency
              <input
                maxLength={3}
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())}
                className="field-input font-mono uppercase"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Phone
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="field-input"
              />
            </label>
            <div className="flex items-end justify-end gap-2 sm:col-span-2">
              <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={isPending} className="btn-primary">
                Save supplier
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {suppliers.length === 0 ? (
        <div className="surface-card flex items-center gap-4 p-6">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-muted)" }}
          >
            <Truck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="m-0 text-sm font-semibold">No suppliers added yet</p>
            <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
              Add digital or physical suppliers before creating purchase orders.
            </p>
          </div>
        </div>
      ) : (
        <div className="table-scroll-region" tabIndex={0} role="region">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Supplier</th>
                <th scope="col">Type</th>
                <th scope="col">Contact</th>
                <th scope="col">Currency</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="font-normal">
                    <div className="font-semibold">{s.name}</div>
                    <div className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                      {s.supplierCode}
                    </div>
                  </th>
                  <td className="text-xs capitalize">
                    {s.supplierType.replace(/_/g, " ")}
                  </td>
                  <td className="text-xs">
                    {s.contactName ?? s.email ?? s.phone ?? "—"}
                  </td>
                  <td className="font-mono text-xs">
                    {s.defaultCurrency ?? "—"}
                  </td>
                  <td>
                    <StatusBadge status={s.status} />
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
