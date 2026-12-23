"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { useToast } from "@astryxdesign/core/Toast";
import { FormDialog, useFormDialog } from "@/components/astryx/form-dialog";
import { FormField } from "@/components/form-field";
import type { SupplyOption } from "@/components/supplies/supply-options";
import { formNumber } from "@/lib/price-change";
import { saveSeriesSizeAction, type SeriesSizeRow } from "@/lib/production";

const NONE = "none";

type Props = {
  seriesId: string;
  seriesName: string;
  size?: SeriesSizeRow;
  supplies: SupplyOption[];
};

/** Adds a size to a series, or edits one; "Link bottle" when that is missing. */
export function SeriesSizeDialog(props: Props) {
  const { seriesName, size } = props;
  const name = size ? `${seriesName} ${size.sizeMl} ml` : seriesName;
  const needsBottle = size !== undefined && size.isActive && size.bottleSupplyId === null;
  const label = needsBottle ? "Link bottle" : size ? "Edit" : "Add size";
  return (
    <FormDialog
      label={label}
      accessibleLabel={
        needsBottle ? `Link a bottle to ${name}` : size ? `Edit ${name}` : `Add a size to ${name}`
      }
      title={size ? "Edit size" : "Add a size"}
      subtitle={name}
      variant={size && !needsBottle ? "ghost" : "secondary"}
      size={size ? "sm" : undefined}
      width={480}
    >
      <SeriesSizeForm {...props} />
    </FormDialog>
  );
}

function SeriesSizeForm({ seriesId, size, supplies }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [sizeMl, setSizeMl] = useState<number>(size?.sizeMl ?? 0);
  const [bottleId, setBottleId] = useState(size?.bottleSupplyId ?? NONE);
  const [boxId, setBoxId] = useState(size?.boxSupplyId ?? NONE);
  const [isActive, setIsActive] = useState(size?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  // What is linked now stays a choice even if its size differs, so changing
  // only the price never drops the link.
  const packagingOptions = (kind: "bottle" | "box", linked: SupplyOption | null) => {
    const fitting = supplies.filter((supply) => supply.kind === kind && supply.sizeMl === sizeMl);
    const choices =
      linked && !fitting.some((supply) => supply.id === linked.id) ? [linked, ...fitting] : fitting;
    return [
      { value: NONE, label: kind === "bottle" ? "No bottle linked" : "No box" },
      ...choices.map((supply) => ({ value: supply.id, label: supply.name })),
    ];
  };
  const bottleOptions = packagingOptions(
    "bottle",
    linkedItem("bottle", size?.bottleSupplyId, size?.bottleName),
  );
  const boxOptions = packagingOptions(
    "box",
    size?.isBoxArchived ? null : linkedItem("box", size?.boxSupplyId, size?.boxName),
  );
  const bottleValue = bottleOptions.some((option) => option.value === bottleId) ? bottleId : NONE;
  const boxValue = boxOptions.some((option) => option.value === boxId) ? boxId : NONE;

  function setSaving(saving: boolean) {
    setPending(saving);
    dialog?.setBusy(saving);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    try {
      const result = await saveSeriesSizeAction({
        seriesId,
        sizeMl,
        isNew: size === undefined,
        defaultRetail: formNumber(form.get("defaultRetail")),
        bottleSupplyId: bottleValue === NONE ? "" : bottleValue,
        boxSupplyId: boxValue === NONE ? "" : boxValue,
        isActive,
      });
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setSaving(false);
        return;
      }
      showToast({ body: size ? "Saved" : "Size added" });
      setSaving(false);
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Reload to check.");
      setSaving(false);
    }
  }

  const fieldError = (name: string) => fieldErrors[name]?.[0];

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        {size ? null : (
          <FormField
            label="Size (ml)"
            name="sizeMl"
            id={`${formId}-sizeMl`}
            type="number"
            min={1}
            step={1}
            required
            placeholder="50"
            value={sizeMl === 0 ? "" : sizeMl}
            onChange={(value) => setSizeMl(Number(value) || 0)}
            error={fieldError("sizeMl")}
            inputClassName="min-h-11"
          />
        )}
        <FormField
          label="Price for new perfumes (₹)"
          name="defaultRetail"
          id={`${formId}-defaultRetail`}
          type="number"
          min={0}
          step="0.01"
          required
          hint="Perfumes you already have keep their price."
          defaultValue={size ? size.defaultRetailCents / 100 : ""}
          error={fieldError("defaultRetail")}
          inputClassName="min-h-11"
        />
        <Selector
          label="Bottle"
          description="Each sale takes one off. Without it, this size cannot be made."
          width="100%"
          value={bottleValue}
          onChange={(value) => setBottleId(String(value))}
          options={bottleOptions}
          controlClassName="min-h-11"
        />
        {sizeMl > 0 && bottleOptions.length === 1 ? (
          <Banner
            status="warning"
            title={`You have no ${sizeMl} ml bottle yet`}
            description="Add it in Packaging and base, then link it here."
            endContent={
              <Button
                label="Open Packaging and base"
                href="/stock/supplies"
                variant="secondary"
                size="sm"
              />
            }
          />
        ) : null}
        <Selector
          label="Box"
          width="100%"
          value={boxValue}
          onChange={(value) => setBoxId(String(value))}
          options={boxOptions}
          controlClassName="min-h-11"
        />
        <CheckboxInput
          label="Sell this size"
          description="Untick it, and no more of this size can be made."
          value={isActive}
          onChange={setIsActive}
        />
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            label={size ? "Save size" : "Add size"}
            variant="primary"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}

function linkedItem(
  kind: "bottle" | "box",
  id: string | null | undefined,
  name: string | null | undefined,
): SupplyOption | null {
  return id && name ? { id, kind, name, sizeMl: null } : null;
}
