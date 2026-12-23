"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { FormField } from "@/components/form-field";
import { PriceChangeDialog } from "@/components/price-change-dialog";
import type { ActionResult } from "@/lib/action-result";
import {
  setProductPhotoAction,
  updateCatalogMediaAction,
  updateCatalogVariantPriceAction,
} from "@/lib/commerce";
import { describePriceChange, formNumber } from "@/lib/price-change";

function AuditedControlForm({
  action,
  children,
  describeChange,
  submitLabel = "Save audited record",
  successMessage,
}: Readonly<{
  action: (formData: FormData) => Promise<ActionResult>;
  children: ReactNode;
  /** Text to confirm before saving, or null to save at once. */
  describeChange?: (formData: FormData) => string | null;
  submitLabel?: string;
  successMessage: string;
}>) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<{ formData: FormData; change: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setMessage(null); setError(null);
    const formData = new FormData(event.currentTarget);
    const change = describeChange?.(formData);
    if (change) {
      setUnconfirmed({ formData, change });
      setConfirmOpen(true);
      return;
    }
    void save(formData);
  }
  async function save(formData: FormData) {
    setPending(true);
    try {
      const result = await action(formData);
      if (!result.ok) {
        const fieldError = result.fieldErrors ? Object.values(result.fieldErrors).flat()[0] : undefined;
        setError(fieldError ?? result.error);
        return;
      }
      setMessage(successMessage);
    } catch {
      setError("The record could not be saved. Reload and try again.");
    } finally {
      setPending(false);
    }
  }
  return <>
  <form onSubmit={onSubmit} className="rounded-md border border-border p-4">
    <VStack gap={3}>
      {children}
      {error ? <Banner status="error" title={error} role="alert" /> : null}
      {message ? <Banner status="success" title={message} role="status" /> : null}
      <HStack justify="end">
        <Button type="submit" size="sm" variant="secondary" label={pending ? "Saving…" : submitLabel} isLoading={pending} />
      </HStack>
    </VStack>
  </form>
  {describeChange ? <PriceChangeDialog
    change={unconfirmed?.change ?? ""}
    isOpen={confirmOpen}
    onOpenChange={setConfirmOpen}
    onConfirm={() => { if (unconfirmed) void save(unconfirmed.formData); }}
  /> : null}
  </>;
}

/** Controlled Astryx checkbox that still posts "on" under `name`, like the native one it replaces. */
function ApprovalCheckbox({ name, label, defaultChecked }: Readonly<{ name: string; label: string; defaultChecked: boolean }>) {
  const [checked, setChecked] = useState(defaultChecked);
  return <div className="flex min-h-11 items-center"><CheckboxInput label={label} htmlName={name} value={checked} onChange={(next) => setChecked(next)} /></div>;
}

function ActiveSwitch({ name, label, defaultChecked }: Readonly<{ name: string; label: string; defaultChecked: boolean }>) {
  const [checked, setChecked] = useState(defaultChecked);
  return <div className="flex min-h-11 items-center"><Switch label={label} htmlName={name} value={checked} onChange={(next) => setChecked(next)} /></div>;
}

export function CatalogVariantPriceControl({ value }: Readonly<{ value: {
  active: boolean;
  amountMinor: number;
  productId: string;
  sizeMl: number;
  sku: string;
  variantId: string;
  version: number;
} }>) {
  // What the typed values are based on. It moves only with this form's own
  // saves, so a page refresh cannot let an old price replace a newer one.
  const [saved, setSaved] = useState({ amountMinor: value.amountMinor, version: value.version });
  async function save(formData: FormData): Promise<ActionResult> {
    const result = await updateCatalogVariantPriceAction(formData);
    if (!result.ok) return result;
    if (result.data) setSaved(result.data);
    return { ok: true };
  }
  return <AuditedControlForm
    action={save}
    describeChange={(formData) => describePriceChange({
      sizeMl: value.sizeMl,
      fromPaise: saved.amountMinor,
      toRupees: formNumber(formData.get("amount")),
    })}
    submitLabel="Save price"
    successMessage="Price saved."
  >
    <input type="hidden" name="productId" value={value.productId} />
    <input type="hidden" name="variantId" value={value.variantId} />
    <input type="hidden" name="expectedVersion" value={saved.version} />
    <Text as="p" weight="medium">{value.sizeMl} ml · {value.sku}</Text>
    <FormField id={`amount-${value.variantId}`} label="Price (INR)" name="amount" type="number" min={0} step="0.01" required defaultValue={value.amountMinor / 100} />
    <ActiveSwitch name="active" label="Active for sale" defaultChecked={value.active} />
  </AuditedControlForm>;
}

/** Sets or replaces the main pack photo; approval is a separate step below. */
export function ProductPhotoControl({ productId, currentPath, currentAltText }: Readonly<{
  productId: string;
  currentPath: string | null;
  currentAltText: string | null;
}>) {
  return <AuditedControlForm action={setProductPhotoAction} successMessage="Photo saved. Now approve it below.">
    <input type="hidden" name="productId" value={productId} />
    <VStack gap={0.5}>
      <Text as="p" weight="medium">{currentPath ? "Replace the main photo" : "Add the main photo"}</Text>
      <Text as="p" type="supporting">The file must already be on the storefront. A changed photo needs approval again; until then the product is not shown for sale.</Text>
    </VStack>
    <FormField id={`photo-path-${productId}`} label="Photo path" name="path" placeholder="/images/azure-tides-50ml.webp" required defaultValue={currentPath ?? ""} />
    <FormField id={`photo-alt-${productId}`} label="What the photo shows" name="altText" required defaultValue={currentAltText ?? ""} />
  </AuditedControlForm>;
}

export function CatalogMediaControl({ value }: Readonly<{ value: {
  altText: string;
  approvalReference: string | null;
  approvedAt: Date | null;
  dimensions: string;
  expectedUpdatedAt: string;
  kind: string;
  mediaId: string;
  position: number;
  productId: string;
  storageKey: string;
} }>) {
  return <AuditedControlForm action={updateCatalogMediaAction} successMessage="Media metadata and evidence saved and audited.">
    <input type="hidden" name="productId" value={value.productId} />
    <input type="hidden" name="mediaId" value={value.mediaId} />
    <input type="hidden" name="expectedUpdatedAt" value={value.expectedUpdatedAt} />
    <VStack gap={0.5}>
      <Text as="p" weight="medium">{value.kind} · {value.dimensions}</Text>
      <Text as="p" type="supporting" wordBreak="break-all">{value.storageKey}</Text>
    </VStack>
    <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
      <FormField id={`alt-${value.mediaId}`} label="Accessible alt text" name="altText" required defaultValue={value.altText} />
      <FormField id={`position-${value.mediaId}`} label="Position" name="position" type="number" min={0} step={1} required defaultValue={value.position} />
    </div>
    <FormField id={`media-ref-${value.mediaId}`} label="Media approval reference" name="approvalReference" defaultValue={value.approvalReference ?? ""} />
    <ApprovalCheckbox name="approved" label="Asset and metadata approved" defaultChecked={Boolean(value.approvedAt)} />
  </AuditedControlForm>;
}
