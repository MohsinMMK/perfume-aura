"use client";

import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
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
 * One PIN code. Only Telangana is deliverable (COM-ADR-035), so the state is
 * fixed; the server validates every field again.
 */
export function ShippingServiceabilityForm({ value }: Readonly<{ value: ShippingServiceabilityValue }>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [postalCode, setPostalCode] = useState(value.postalCode);
  const [district, setDistrict] = useState(value.district ?? "");
  const [courier, setCourier] = useState<string>(value.courier ?? "");
  const [minDays, setMinDays] = useState<number | null>(value.deliveryMinBusinessDays);
  const [maxDays, setMaxDays] = useState<number | null>(value.deliveryMaxBusinessDays);
  const [active, setActive] = useState(value.active);
  const key = value.postalCode || "new";
  const isExisting = value.expectedUpdatedAt !== "missing";
  const legacyState = isExisting && value.stateCode !== "TS";
  const fe = (name: string) => fieldErrors[name]?.[0];
  const status = (name: string) => (fe(name) ? { type: "error" as const, message: fe(name) } : undefined);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError(null); setFieldErrors({}); setMessage(null);
    try {
      const result = await updateShippingServiceabilityAction(new FormData(event.currentTarget));
      if (!result.ok) { setError(result.error); setFieldErrors(result.fieldErrors ?? {}); return; }
      setMessage("PIN-code serviceability saved.");
    } catch { setError("PIN-code serviceability could not be saved. Reload and try again."); }
    finally { setPending(false); }
  }
  return <form onSubmit={onSubmit} className="grid gap-4 rounded-md border border-border p-4 lg:grid-cols-[8rem_minmax(0,1fr)_10rem_7rem_7rem_auto] lg:items-end">
    <input type="hidden" name="expectedUpdatedAt" value={value.expectedUpdatedAt} />
    <input type="hidden" name="stateCode" value="TS" />
    <TextInput id={`postal-${key}`} label="PIN code" htmlName="postalCode" value={postalCode} onChange={(next) => setPostalCode(next)} isRequired isReadOnly={isExisting} status={status("postalCode")} description={legacyState ? "Saving sets the state to Telangana." : "Telangana"} />
    <TextInput id={`district-${key}`} label="District" htmlName="district" value={district} onChange={(next) => setDistrict(next)} isOptional status={status("district")} />
    <Selector label="Courier" htmlName="courier" options={courierOptions} value={courier} onChange={(next) => setCourier(String(next ?? ""))} placeholder="Choose…" isRequired width="100%" status={status("courier")} />
    <NumberInput id={`min-${key}`} label="Min days" htmlName="deliveryMinBusinessDays" value={minDays} onChange={(next) => setMinDays(next)} min={1} max={15} step={1} isRequired status={status("deliveryMinBusinessDays")} />
    <NumberInput id={`max-${key}`} label="Max days" htmlName="deliveryMaxBusinessDays" value={maxDays} onChange={(next) => setMaxDays(next)} min={1} max={15} step={1} isRequired status={status("deliveryMaxBusinessDays")} />
    <div className="flex flex-wrap items-center gap-3"><div className="flex min-h-11 items-center"><CheckboxInput label="Active" htmlName="active" value={active} onChange={(next) => setActive(next)} /></div><Button type="submit" size="sm" variant="secondary" label={pending ? "Saving…" : "Save"} isLoading={pending} /></div>
    {error ? <div className="lg:col-span-6"><Banner status="error" title={error} role="alert" /></div> : null}{message ? <div className="lg:col-span-6"><Banner status="success" title={message} role="status" /></div> : null}
  </form>;
}
