"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { FULFILLMENT_MODES, PRODUCT_TYPES } from "@/db/schema";
import { createProductAction } from "@/modules/catalog/actions";

export function CreateProductForm({
  organizationId,
}: {
  organizationId: string;
}) {
  const router = useRouter();
  const nameId = useId();
  const skuId = useId();
  const typeId = useId();
  const fulfillId = useId();
  const upstreamId = useId();
  const descId = useId();

  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [productType, setProductType] = useState<string>("ai_tool");
  const [fulfillmentMode, setFulfillmentMode] = useState<string>("manual_provision");
  const [upstreamProviderName, setUpstreamProviderName] = useState("");
  const [description, setDescription] = useState("");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    title: string;
    detail?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createProductAction({
        expectedOrganizationId: organizationId,
        name,
        sku: sku || undefined,
        productType,
        fulfillmentMode,
        upstreamProviderName: upstreamProviderName || undefined,
        description: description || undefined,
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          title: "Could not create product",
          detail: res.error.message,
        });
        return;
      }
      setName("");
      setSku("");
      setUpstreamProviderName("");
      setDescription("");
      setFeedback({
        tone: "success",
        title: `Product ${res.data.sku} created`,
      });
      router.refresh();
    });
  }

  return (
    <section
      className="rounded-lg p-5 sm:p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "var(--surface-shadow)",
      }}
    >
      <h2 className="m-0 text-base font-semibold">Add product</h2>
      {feedback ? (
        <div className="mt-3">
          <AlertBanner tone={feedback.tone} title={feedback.title}>
            {feedback.detail}
          </AlertBanner>
        </div>
      ) : null}
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-sm font-medium">
              Product name<span aria-hidden="true"> *</span>
            </label>
            <input
              id={nameId}
              required
              disabled={isPending}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field-input"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={skuId} className="text-sm font-medium">
              SKU (optional)
            </label>
            <input
              id={skuId}
              disabled={isPending}
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="field-input font-mono text-sm"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={typeId} className="text-sm font-medium">
              Category
            </label>
            <select
              id={typeId}
              disabled={isPending}
              value={productType}
              onChange={(e) => setProductType(e.target.value)}
              className="field-input"
            >
              {PRODUCT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={fulfillId} className="text-sm font-medium">
              Fulfillment mode
            </label>
            <select
              id={fulfillId}
              disabled={isPending}
              value={fulfillmentMode}
              onChange={(e) => setFulfillmentMode(e.target.value)}
              className="field-input"
            >
              {FULFILLMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={upstreamId} className="text-sm font-medium">
              Upstream provider (note only)
            </label>
            <input
              id={upstreamId}
              disabled={isPending}
              placeholder="e.g. OpenAI, Adobe, Netflix"
              value={upstreamProviderName}
              onChange={(e) => setUpstreamProviderName(e.target.value)}
              className="field-input"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={descId} className="text-sm font-medium">
              Description
            </label>
            <input
              id={descId}
              disabled={isPending}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="field-input"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={isPending} className="btn-primary">
            {isPending ? "Saving..." : "Create product"}
          </button>
        </div>
      </form>
    </section>
  );
}
