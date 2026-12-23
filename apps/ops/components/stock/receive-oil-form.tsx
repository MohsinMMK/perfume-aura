"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { ML_PER_KG_OIL_BOTTLE } from "@perfume-aura/db/oil-math";
import { useFormDialog, useSaveKeys } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import {
  OilAmountField,
  OilPerfumePicker,
  TypedNumber,
  type OilFormPerfume,
} from "@/components/stock/oil-fields";
import { receiveOilAction } from "@/lib/oil";
import { formatExactVolume, parseVolume, type VolumeUnit } from "@/lib/volume";

type Props = {
  perfumes: readonly OilFormPerfume[];
  /** Already chosen, from a row or a link. */
  perfumeId?: string;
  canViewCost: boolean;
};

const OTHER_SIZE = "other";

export function ReceiveOilForm({ perfumes, perfumeId = "", canViewCost }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [productId, setProductId] = useState(perfumeId);
  const [bottles, setBottles] = useState("1");
  const [size, setSize] = useState(String(ML_PER_KG_OIL_BOTTLE));
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<VolumeUnit>("ml");
  const saveKeys = useSaveKeys();
  const saveName = "add-oil";

  const bottleMl = size === OTHER_SIZE ? parseVolume(amount, unit) : Number(size);
  const bottleCount = /^\d+$/.test(bottles.trim()) ? Number(bottles) : 0;
  const totalMl = bottleCount * (bottleMl ?? 0);
  const perfume = perfumes.find((row) => row.id === productId);
  const fieldError = (name: string) => fieldErrors[name]?.[0];

  function fail(message: string, fields: Record<string, string[]> = {}) {
    setError(message);
    setFieldErrors(fields);
    setPending(false);
    dialog?.setBusy(false);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!productId) return fail("Pick a perfume", { productId: ["Pick a perfume"] });
    if (!bottleMl) {
      return fail("Check the bottle size", { bottleMl: ["Enter a number, such as 750"] });
    }
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const payload = {
      idempotencyKey: saveKeys.take(saveName),
      productId,
      bottles: bottleCount,
      bottleMl,
      supplierName: text("supplierName"),
      supplierReference: text("supplierReference"),
      totalCost: text("totalCost") === "" ? undefined : Number(text("totalCost")),
      receivedDate: text("receivedDate"),
      note: text("note"),
    };
    try {
      const result = await receiveOilAction(payload);
      if (!result.ok) {
        fail(result.error, result.fieldErrors);
        return;
      }
      saveKeys.done(saveName);
      showToast({
        body: `Added ${formatExactVolume(result.data?.receivedMl ?? totalMl)} of ${perfume?.name ?? "oil"}`,
      });
      setPending(false);
      dialog?.close();
      router.refresh();
    } catch {
      fail("We could not tell if the oil was saved. Press Add oil again; it will not be added twice.");
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        {perfumeId && perfumes.length === 1 ? null : (
          <OilPerfumePicker
            perfumes={perfumes}
            value={productId}
            onChange={setProductId}
            error={fieldError("productId")}
          />
        )}
        <Grid columns={{ minWidth: 200, max: 2 }} gap={4} align="start">
          <TypedNumber
            id={`${formId}-bottles`}
            label="How many bottles"
            value={bottles}
            onChange={setBottles}
            isWhole
            error={fieldError("bottles")}
          />
          <Selector
            label="Size of each"
            options={[
              { value: String(ML_PER_KG_OIL_BOTTLE), label: "1 kg (1 litre)" },
              { value: "500", label: "500 ml" },
              { value: OTHER_SIZE, label: "Another size" },
            ]}
            value={size}
            onChange={setSize}
            width="100%"
          />
        </Grid>
        {size === OTHER_SIZE ? (
          <OilAmountField
            id={`${formId}-amount`}
            label="Oil in each bottle"
            value={amount}
            onChange={setAmount}
            unit={unit}
            onUnitChange={setUnit}
            error={fieldError("bottleMl")}
          />
        ) : null}
        <Text as="p" weight="medium" aria-live="polite">
          {totalMl > 0 ? `Adds ${formatExactVolume(totalMl)}` : "Enter the amount"}
        </Text>
        <Grid columns={{ minWidth: 200, max: 2 }} gap={4} align="start">
          <FormField
            id={`${formId}-supplier`}
            label="Supplier"
            name="supplierName"
            error={fieldError("supplierName")}
          />
          <FormField
            id={`${formId}-bill`}
            label="Bill number"
            name="supplierReference"
            error={fieldError("supplierReference")}
          />
          <FormField
            id={`${formId}-date`}
            label="Bought on"
            name="receivedDate"
            type="date"
            error={fieldError("receivedDate")}
          />
          {canViewCost ? (
            <FormField
              id={`${formId}-cost`}
              label="Total cost (₹)"
              name="totalCost"
              type="number"
              min={0}
              step="0.01"
              error={fieldError("totalCost")}
            />
          ) : null}
        </Grid>
        <TextAreaField
          id={`${formId}-note`}
          label="Note"
          name="note"
          rows={2}
          error={fieldError("note")}
        />
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            variant="primary"
            label="Add oil"
            isLoading={pending}
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
