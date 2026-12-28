"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { indianStateOptions } from "@perfume-aura/db/indian-states";
import { ApprovalCheckbox } from "@/components/commerce/catalog-commercial-controls";
import { useDialogForm } from "@/components/commerce/use-dialog-form";
import { updateShippingServiceabilityAction } from "@/lib/commerce";

export type ShippingServiceabilityValue = Readonly<{
  active: boolean;
  courier: "shiprocket" | "manual" | null;
  deliveryMaxBusinessDays: number;
  deliveryMinBusinessDays: number;
  district: string | null;
  expectedUpdatedAt: string;
  postalCode: string;
  stateCode: string | null;
}>;

const courierOptions = [
  { value: "shiprocket", label: "Shiprocket" },
  { value: "manual", label: "Own rider" },
];

/**
 * One PIN code, in a `FormDialog`. The state chosen here becomes the state of
 * every address with this PIN; the server checks every field again.
 */
export function ShippingServiceabilityForm({ value }: Readonly<{ value: ShippingServiceabilityValue }>) {
  const form = useDialogForm({ action: updateShippingServiceabilityAction, successMessage: "PIN code saved." });
  const [postalCode, setPostalCode] = useState(value.postalCode);
  const [stateCode, setStateCode] = useState<string>(value.stateCode ?? "");
  const [district, setDistrict] = useState(value.district ?? "");
  const [courier, setCourier] = useState<string>(value.courier ?? "");
  const [minDays, setMinDays] = useState<number | null>(value.deliveryMinBusinessDays);
  const [maxDays, setMaxDays] = useState<number | null>(value.deliveryMaxBusinessDays);
  // The dialog keeps the version it opened with, so a refresh behind it cannot hide a newer save.
  const [expectedUpdatedAt] = useState(value.expectedUpdatedAt);
  const isExisting = expectedUpdatedAt !== "missing";
  const status = (name: string) => {
    const message = form.fieldError(name);
    return message ? { type: "error" as const, message } : undefined;
  };
  return (
    <form onSubmit={form.onSubmit}>
      <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
      <FormLayout>
        <TextInput
          label="PIN code"
          htmlName="postalCode"
          value={postalCode}
          onChange={(next) => setPostalCode(next)}
          isRequired
          isReadOnly={isExisting}
          status={status("postalCode")}
        />
        <Selector
          label="State or union territory"
          htmlName="stateCode"
          options={[...indianStateOptions]}
          value={stateCode}
          onChange={(next) => setStateCode(String(next ?? ""))}
          hasSearch
          placeholder="Choose…"
          isRequired
          width="100%"
          status={status("stateCode")}
        />
        <TextInput label="District" htmlName="district" value={district} onChange={(next) => setDistrict(next)} isOptional status={status("district")} />
        <Selector
          label="Courier"
          htmlName="courier"
          options={courierOptions}
          value={courier}
          onChange={(next) => setCourier(String(next ?? ""))}
          placeholder="Choose…"
          isRequired
          width="100%"
          status={status("courier")}
        />
        <Grid columns={{ minWidth: 180 }} gap={4}>
          <NumberInput label="Fastest, in working days" htmlName="deliveryMinBusinessDays" value={minDays} onChange={(next) => setMinDays(next)} min={1} max={15} step={1} isRequired status={status("deliveryMinBusinessDays")} />
          <NumberInput label="Slowest, in working days" htmlName="deliveryMaxBusinessDays" value={maxDays} onChange={(next) => setMaxDays(next)} min={1} max={15} step={1} isRequired status={status("deliveryMaxBusinessDays")} />
        </Grid>
        <ApprovalCheckbox name="active" label="Deliver here" defaultChecked={value.active} />
        {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" className="min-h-11" label="Save PIN code" isLoading={form.pending} />
        </HStack>
      </FormLayout>
    </form>
  );
}
