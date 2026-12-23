"use client";

import { useEffect, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { FileInput } from "@astryxdesign/core/FileInput";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { FormDialogWindow } from "@/components/astryx/form-dialog";
import { useDialogForm } from "@/components/commerce/use-dialog-form";
import { FormField } from "@/components/form-field";
import { PriceChangeDialog } from "@/components/price-change-dialog";
import {
  setProductPhotoAction,
  updateCatalogMediaAction,
  updateCatalogVariantPriceAction,
  uploadProductPhotoAction,
} from "@/lib/commerce";
import { shrinkPhoto, UPLOADED_PHOTO_PREFIX } from "@/lib/photo-upload";
import { describePriceChange, formNumber } from "@/lib/price-change";

/** Controlled Astryx checkbox that still posts "on" under `name`, like a native one. */
export function ApprovalCheckbox({ name, label, defaultChecked }: Readonly<{ name: string; label: string; defaultChecked: boolean }>) {
  const [checked, setChecked] = useState(defaultChecked);
  return <CheckboxInput label={label} htmlName={name} value={checked} onChange={(next) => setChecked(next)} className="min-h-11" />;
}

type PriceValue = Readonly<{
  active: boolean;
  amountMinor: number;
  productId: string;
  sizeMl: number;
  variantId: string;
  version: number;
}>;

type ConfirmChange = (change: string, save: () => void) => void;

function PriceForm({ value, confirmChange }: Readonly<{ value: PriceValue; confirmChange: ConfirmChange }>) {
  // What the typed price is based on. A page refresh behind the dialog does not
  // move it, so an old price cannot replace a newer one.
  const [opened] = useState({ amountMinor: value.amountMinor, version: value.version });
  const [active, setActive] = useState(value.active);
  const form = useDialogForm({
    action: async (formData) => {
      const result = await updateCatalogVariantPriceAction(formData);
      return result.ok ? { ok: true } : result;
    },
    successMessage: "Price saved.",
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        const change = describePriceChange({
          sizeMl: value.sizeMl,
          fromPaise: opened.amountMinor,
          toRupees: formNumber(formData.get("amount")),
        });
        if (change) confirmChange(change, () => void form.save(formData));
        else void form.save(formData);
      }}
    >
      <input type="hidden" name="productId" value={value.productId} />
      <input type="hidden" name="variantId" value={value.variantId} />
      <input type="hidden" name="expectedVersion" value={opened.version} />
      <FormLayout>
        <FormField
          id={`amount-${value.variantId}`}
          label="Price in rupees"
          name="amount"
          type="number"
          min={0}
          step="0.01"
          required
          defaultValue={opened.amountMinor / 100}
          hint="The same price is used in the shop, on invoices and on the website."
          error={form.fieldError("amount")}
        />
        <Switch label="For sale on the website" htmlName="active" value={active} onChange={(next) => setActive(next)} />
        {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" className="min-h-11" label="Save price" isLoading={form.pending} />
        </HStack>
      </FormLayout>
    </form>
  );
}

/** One size's price and whether the website may sell it. */
export function CatalogPriceButton({ value }: Readonly<{ value: PriceValue }>) {
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<{ change: string; save: () => void } | null>(null);
  return (
    <>
      <Button
        label="Change price"
        aria-label={`Change price, ${value.sizeMl} ml`}
        variant="secondary"
        className="min-h-11"
        onClick={() => setIsOpen(true)}
      />
      <PriceChangeDialog
        change={unconfirmed?.change ?? ""}
        isOpen={isConfirmOpen}
        onOpenChange={setIsConfirmOpen}
        onConfirm={() => unconfirmed?.save()}
      />
      <FormDialogWindow isOpen={isOpen} onOpenChange={setIsOpen} title="Change price" subtitle={`${value.sizeMl} ml`} width={480}>
        <PriceForm
          value={value}
          confirmChange={(change, save) => {
            setUnconfirmed({ change, save });
            setIsConfirmOpen(true);
          }}
        />
      </FormDialogWindow>
    </>
  );
}

/** Sets or replaces the main photo; approving it is a separate step. Sits in a `FormDialog`. */
export function ProductPhotoForm({ productId, currentPath, currentAltText }: Readonly<{
  productId: string;
  currentPath: string | null;
  currentAltText: string | null;
}>) {
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<Readonly<{ blob: Blob; preview: string }> | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const form = useDialogForm({
    action: (formData) => {
      if (!photo) return setProductPhotoAction(formData);
      formData.set("photo", photo.blob);
      return uploadProductPhotoAction(formData);
    },
    successMessage: "Photo saved. Now approve it.",
  });
  const preview = photo?.preview;
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function onFile(next: File | File[] | null) {
    const chosen = Array.isArray(next) ? next[0] ?? null : next;
    setFile(chosen);
    setPhoto(null);
    setFileError(null);
    if (!chosen) return;
    setPreparing(true);
    const blob = await shrinkPhoto(chosen);
    setPreparing(false);
    if (blob) setPhoto({ blob, preview: URL.createObjectURL(blob) });
    else setFileError("This photo cannot be opened here. Save it as a JPG or PNG and choose it again.");
  }

  const photoError = fileError ?? form.fieldError("photo");
  return (
    <form onSubmit={form.onSubmit}>
      <input type="hidden" name="productId" value={productId} />
      <FormLayout>
        <Banner status="info" title="A new photo needs your approval. Until then the perfume is not shown for sale." />
        <FileInput
          label="Photo from this device"
          accept="image/*"
          value={file}
          onChange={(next) => void onFile(next)}
          isDisabled={preparing || form.pending}
          isOptional
          width="100%"
          {...(photoError ? { status: { type: "error" as const, message: photoError } } : {})}
        />
        {preparing ? <Text as="p" role="status">Preparing the photo…</Text> : null}
        {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
        {preview ? <img src={preview} alt="The photo you chose" className="max-h-64 w-full object-contain" /> : null}
        {file ? null : (
          <FormField
            id={`photo-path-${productId}`}
            label="Or the address of a photo already on the website"
            name="path"
            placeholder="/images/azure-tides-50ml.webp"
            required
            defaultValue={currentPath?.startsWith(UPLOADED_PHOTO_PREFIX) ? "" : currentPath ?? ""}
            error={form.fieldError("path")}
          />
        )}
        <FormField
          id={`photo-alt-${productId}`}
          label="What the photo shows"
          name="altText"
          hint="Read aloud to customers who cannot see it."
          required
          defaultValue={currentAltText ?? ""}
          error={form.fieldError("altText")}
        />
        {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" className="min-h-11" label="Save photo" isLoading={form.pending} isDisabled={file !== null && photo === null} />
        </HStack>
      </FormLayout>
    </form>
  );
}

export type CatalogMediaValue = Readonly<{
  altText: string;
  approvalReference: string | null;
  isApproved: boolean;
  expectedUpdatedAt: string;
  mediaId: string;
  position: number;
  productId: string;
}>;

/** Describes, orders and approves one photo. Sits in a `FormDialog`. */
export function CatalogMediaForm({ value }: Readonly<{ value: CatalogMediaValue }>) {
  const form = useDialogForm({ action: updateCatalogMediaAction, successMessage: "Photo saved." });
  return (
    <form onSubmit={form.onSubmit}>
      <input type="hidden" name="productId" value={value.productId} />
      <input type="hidden" name="mediaId" value={value.mediaId} />
      <input type="hidden" name="expectedUpdatedAt" value={value.expectedUpdatedAt} />
      <FormLayout>
        <FormField
          id={`alt-${value.mediaId}`}
          label="What the photo shows"
          name="altText"
          hint="Read aloud to customers who cannot see it."
          required
          defaultValue={value.altText}
          error={form.fieldError("altText")}
        />
        <FormField
          id={`position-${value.mediaId}`}
          label="Place in the row of photos"
          name="position"
          type="number"
          min={0}
          step={1}
          hint="0 is the main photo."
          required
          defaultValue={value.position}
          error={form.fieldError("position")}
        />
        <ApprovalCheckbox name="approved" label="Photo approved" defaultChecked={value.isApproved} />
        <FormField
          id={`media-ref-${value.mediaId}`}
          label="Who approved it, or where that is written"
          name="approvalReference"
          defaultValue={value.approvalReference ?? ""}
          error={form.fieldError("approvalReference")}
        />
        {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" className="min-h-11" label="Save photo" isLoading={form.pending} />
        </HStack>
      </FormLayout>
    </form>
  );
}
