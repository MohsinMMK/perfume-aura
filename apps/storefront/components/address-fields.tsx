"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@perfume-aura/ui/components/field";
import { Label } from "@perfume-aura/ui/components/label";
import { NativeRadio } from "@perfume-aura/ui/components/native-choice";
import { NativeSelect, NativeSelectOption } from "@perfume-aura/ui/components/native-select";
import { indianStateOptions } from "@perfume-aura/db/indian-states";
import {
  addressTypeLabels,
  addressTypes,
  type DeliveryAddress,
} from "@/lib/delivery-address";
import { isPinCode, pinCheckMessage, readPinCheck, type PinCheckResult } from "@/lib/pin-check-result";
import { fieldLabelClass, FormField } from "./form-field";

export type AddressFieldError = Readonly<{ field: string; message: string }>;

type TextField = Readonly<{
  name: "recipientName" | "phone" | "alternatePhone" | "addressLine1" | "addressLine2" | "landmark";
  label: string;
  autoComplete: string;
  type?: "tel";
  min?: number;
  max: number;
  wide?: boolean;
}>;

const lineFields: readonly TextField[] = [
  { name: "addressLine1", label: "House, flat or building", autoComplete: "address-line1", min: 5, max: 240, wide: true },
  { name: "addressLine2", label: "Area, street or locality", autoComplete: "address-line2", min: 2, max: 240, wide: true },
  { name: "landmark", label: "Landmark (optional)", autoComplete: "off", max: 160, wide: true },
];
const recipientFields: readonly TextField[] = [
  { name: "recipientName", label: "Recipient name", autoComplete: "name", min: 2, max: 160, wide: true },
  { name: "phone", label: "Mobile number", autoComplete: "tel", type: "tel", min: 10, max: 20 },
  { name: "alternatePhone", label: "Alternate mobile (optional)", autoComplete: "off", type: "tel", max: 20 },
];
const fieldNames = [...lineFields, ...recipientFields].map((field) => field.name);

/** The posted address. The PIN list overrules the state where it knows the PIN. */
export function readAddressForm(form: HTMLFormElement): Record<string, FormDataEntryValue | null> {
  const data = new FormData(form);
  return Object.fromEntries(
    ["postalCode", "city", "stateCode", "addressType", ...fieldNames].map((name) => [name, data.get(name)]),
  );
}

export type AddressEntry = Readonly<{
  postalCode: string;
  city: string;
  /** Empty until the PIN or the customer names it. */
  stateCode: string;
  checking: boolean;
  result: PinCheckResult | null;
  changePostalCode: (value: string) => void;
  changeCity: (value: string) => void;
  changeState: (value: string) => void;
  checkAgain: () => void;
}>;

/**
 * The PIN, the city and state it fills in and the delivery answer. A sixth
 * digit starts the lookup; a newer PIN cancels an older one. The district
 * replaces the city only while the customer has not typed one of their own.
 */
export function useAddressEntry(
  initial?: Pick<DeliveryAddress, "postalCode" | "city" | "stateCode">,
): AddressEntry {
  const [postalCode, setPostalCode] = useState(initial?.postalCode ?? "");
  const [place, setPlace] = useState({ city: initial?.city ?? "", filled: initial?.city ?? "" });
  const [state, setState] = useState({ code: initial?.stateCode ?? "", filled: initial?.stateCode ?? "" });
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<PinCheckResult | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function check(candidate: string) {
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    let answer: PinCheckResult;
    try {
      const response = await fetch("/api/account/delivery-area", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postalCode: candidate }),
        cache: "no-store",
        signal: controller.signal,
      });
      answer = readPinCheck(candidate, response.status, await response.json().catch(() => null));
    } catch {
      answer = { kind: "error" };
    }
    if (controller.signal.aborted) return;
    setChecking(false);
    setResult(answer);
    if (answer.kind === "deliverable" && answer.stateCode) {
      setState({ code: answer.stateCode, filled: answer.stateCode });
    }
    // A PIN outside the area clears the district the last PIN filled in.
    const place = answer.kind === "deliverable" ? answer.district : answer.kind === "outside" ? "" : null;
    if (place !== null) {
      setPlace((current) => current.city.trim() === "" || current.city === current.filled
        ? { city: place, filled: place }
        : current);
    }
  }

  return {
    postalCode,
    city: place.city,
    stateCode: state.code,
    checking,
    result,
    changePostalCode(value) {
      const next = value.replace(/\D/g, "").slice(0, 6);
      if (next === postalCode) return;
      request.current?.abort();
      setPostalCode(next);
      // The last PIN's state may be wrong for this one; the customer's own choice stays.
      setState((current) => current.code === current.filled ? { code: "", filled: "" } : current);
      setResult(null);
      setChecking(false);
      if (isPinCode(next)) void check(next);
      else if (next.length === 6) setResult({ kind: "invalid" });
    },
    changeCity(city) {
      setPlace((current) => ({ ...current, city }));
    },
    changeState(code) {
      setState((current) => ({ ...current, code }));
    },
    checkAgain() {
      if (isPinCode(postalCode)) void check(postalCode);
    },
  };
}

/** PIN first, then the place it fills in, the street lines and the recipient. */
export function AddressFields({
  entry,
  initial,
  error,
  disabled = false,
}: Readonly<{
  entry: AddressEntry;
  initial?: DeliveryAddress;
  error: AddressFieldError | null;
  disabled?: boolean;
}>) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error) return;
    container.current?.querySelector<HTMLElement>(`[name="${CSS.escape(error.field)}"]`)?.focus();
  }, [error]);

  const { result } = entry;
  const errorFor = (name: string) => error?.field === name ? error.message : null;
  // Once the PIN names its state there is nothing else to choose.
  const pinState = result?.kind === "deliverable" ? result.stateCode : null;
  const stateOptions = pinState ? indianStateOptions.filter((option) => option.value === pinState) : indianStateOptions;
  const stateError = errorFor("stateCode");
  const pinStatusId = `${id}-pin-status`;

  function textField({ name, label, autoComplete, type, min, max, wide }: TextField) {
    return (
      <FormField
        key={name}
        id={`${id}-${name}`}
        name={name}
        label={label}
        type={type ?? "text"}
        autoComplete={autoComplete}
        defaultValue={initial?.[name] ?? ""}
        required={min !== undefined}
        minLength={min}
        maxLength={max}
        disabled={disabled}
        error={errorFor(name)}
        className={wide ? "sm:col-span-2" : ""}
      />
    );
  }

  return (
    <div ref={container} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <FormField
          id={`${id}-pin`}
          name="postalCode"
          label="PIN code"
          inputMode="numeric"
          autoComplete="postal-code"
          pattern="[1-9][0-9]{5}"
          title="Enter a 6-digit PIN code"
          required
          value={entry.postalCode}
          onChange={(event) => entry.changePostalCode(event.currentTarget.value)}
          disabled={disabled}
          error={errorFor("postalCode")}
          aria-describedby={pinStatusId}
        />
        <p id={pinStatusId} role="status" className={`mt-2 min-h-5 text-sm leading-5 ${result?.kind === "outside" ? "text-destructive" : "text-muted-foreground"}`}>
          {entry.checking
            ? "Checking delivery…"
            : result
              ? pinCheckMessage(result)
              : "We deliver across India, by road."}
        </p>
        {result?.kind === "error" ? (
          <Button type="button" variant="outline" onClick={entry.checkAgain} className="mt-2 px-4">Check again</Button>
        ) : null}
      </div>
      <FormField
        id={`${id}-city`}
        name="city"
        label="City or district"
        autoComplete="address-level2"
        required
        minLength={2}
        maxLength={120}
        value={entry.city}
        onChange={(event) => entry.changeCity(event.currentTarget.value)}
        disabled={disabled}
        error={errorFor("city")}
      />
      <Field className="gap-2" data-invalid={Boolean(stateError) || undefined}>
        <div className="relative">
          <FieldLabel htmlFor={`${id}-state`} className={fieldLabelClass}>State or union territory</FieldLabel>
          <NativeSelect
            id={`${id}-state`}
            name="stateCode"
            autoComplete="address-level1"
            required
            value={entry.stateCode}
            onChange={(event) => entry.changeState(event.currentTarget.value)}
            disabled={disabled}
            aria-invalid={Boolean(stateError) || undefined}
            aria-describedby={stateError ? `${id}-state-error` : undefined}
            className="w-full [&>select]:pb-1.5 [&>select]:pt-6"
          >
            {pinState ? null : <NativeSelectOption value="">Choose</NativeSelectOption>}
            {stateOptions.map(({ value, label }) => <NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        {stateError ? <FieldError id={`${id}-state-error`}>{stateError}</FieldError> : null}
      </Field>
      {lineFields.map(textField)}
      {recipientFields.map(textField)}
      <FieldSet className="gap-0 sm:col-span-2" disabled={disabled}>
        <FieldLegend variant="label" className="mb-1 font-normal text-muted-foreground">Address type</FieldLegend>
        <div className="flex flex-wrap gap-x-6">
          {addressTypes.map((type) => (
            <Label key={type} className="min-h-11 min-w-11 font-normal">
              <NativeRadio name="addressType" value={type} defaultChecked={type === (initial?.addressType ?? "home")} />
              {addressTypeLabels[type]}
            </Label>
          ))}
        </div>
      </FieldSet>
    </div>
  );
}
