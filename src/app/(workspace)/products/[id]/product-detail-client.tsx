"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FULFILLMENT_MODES, PRODUCT_TYPES } from "@/db/schema";
import {
  toggleProductActiveAction,
  updateProductAction,
} from "@/modules/catalog/actions";

export function ProductDetailActions({
  organizationId,
  product,
  canUpdate,
  canArchive,
}: {
  organizationId: string;
  product: {
    id: string;
    name: string;
    description: string;
    productType: string;
    fulfillmentMode: string;
    upstreamProviderName: string;
    isActive: boolean;
  };
  canUpdate: boolean;
  canArchive: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showEdit, setShowEdit] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [name, setName] = useState(product.name);
  const [description, setDescription] = useState(product.description);
  const [productType, setProductType] = useState(product.productType);
  const [fulfillmentMode, setFulfillmentMode] = useState(product.fulfillmentMode);
  const [upstreamProviderName, setUpstreamProviderName] = useState(
    product.upstreamProviderName,
  );
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateProductAction({
        expectedOrganizationId: organizationId,
        productId: product.id,
        name,
        description: description || undefined,
        productType,
        fulfillmentMode,
        upstreamProviderName: upstreamProviderName || undefined,
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Could not update product",
          detail: res.error.message,
        });
        return;
      }
      setShowEdit(false);
      setFeedback({ tone: "success", title: "Product updated" });
      router.refresh();
    });
  }

  function executeToggleActive() {
    setConfirmArchiveOpen(false);
    setFeedback(null);
    startTransition(async () => {
      const res = await toggleProductActiveAction({
        expectedOrganizationId: organizationId,
        productId: product.id,
        isActive: !product.isActive,
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Action failed",
          detail: res.error.message,
        });
        return;
      }
      setFeedback({
        tone: "success",
        title: product.isActive ? "Product archived" : "Product restored",
      });
      router.refresh();
    });
  }

  function handleToggleActive() {
    if (product.isActive) {
      setConfirmArchiveOpen(true);
      return;
    }
    executeToggleActive();
  }

  if (!canUpdate && !canArchive) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {canUpdate ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setName(product.name);
              setDescription(product.description);
              setProductType(product.productType);
              setFulfillmentMode(product.fulfillmentMode);
              setUpstreamProviderName(product.upstreamProviderName);
              setShowEdit((v) => !v);
            }}
            className="btn-secondary text-xs"
          >
            {showEdit ? "Cancel edit" : "Edit product"}
          </button>
        ) : null}
        {canArchive ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handleToggleActive}
            className={product.isActive ? "btn-danger text-xs" : "btn-secondary text-xs"}
          >
            {product.isActive ? "Archive product" : "Restore product"}
          </button>
        ) : null}
      </div>

      {feedback ? (
        <AlertBanner tone={feedback.tone} title={feedback.title}>
          {feedback.detail}
        </AlertBanner>
      ) : null}

      {showEdit && canUpdate ? (
        <section className="surface-card p-5">
          <h2 className="m-0 mb-3 text-base font-semibold">Edit product</h2>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs font-medium">
                Product name *
                <input
                  required
                  disabled={isPending}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Category
                <select
                  disabled={isPending}
                  value={productType}
                  onChange={(e) => setProductType(e.target.value)}
                  className="field-input text-sm"
                >
                  {PRODUCT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Fulfillment mode
                <select
                  disabled={isPending}
                  value={fulfillmentMode}
                  onChange={(e) => setFulfillmentMode(e.target.value)}
                  className="field-input text-sm"
                >
                  {FULFILLMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Upstream provider (note only)
                <input
                  disabled={isPending}
                  value={upstreamProviderName}
                  onChange={(e) => setUpstreamProviderName(e.target.value)}
                  className="field-input text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">
                Description
                <input
                  disabled={isPending}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="field-input text-sm"
                />
              </label>
            </div>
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
      <ConfirmDialog
        open={confirmArchiveOpen}
        title="Archive product?"
        description="Archived products and their plans cannot be selected for new sales until restored. Historical sales remain unchanged."
        confirmLabel="Archive product"
        cancelLabel="Cancel"
        isDanger
        isPending={isPending}
        onConfirm={executeToggleActive}
        onCancel={() => setConfirmArchiveOpen(false)}
      />
    </div>
  );
}
