"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Input } from "@perfume-aura/ui/components/input";
import {
  addressTypeLabels,
  addressTypes,
  indianStateNames,
  newAddressStateCode,
  type DeliveryAddress,
} from "@/lib/delivery-address";
import { isPinCode, pinCheckMessage, readPinCheck, type PinCheckResult } from "@/lib/pin-check-result";

// `checkout:` applies inside the dark checkout, where the label sits inside its field.
const headingClass = "mb-2 block text-xs font-semibold uppercase tracking-[0.16em] checkout:text-sm checkout:font-normal checkout:normal-case checkout:tracking-normal checkout:text-[var(--aura-form-muted)]";
const labelClass = `${headingClass} checkout:pointer-events-none checkout:absolute checkout:left-3 checkout:top-2 checkout:z-10 checkout:mb-0 checkout:text-xs checkout:leading-4`;
const focusClass = "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-form-accent)] focus-visible:ring-0";
const inputClass = `min-h-12 rounded-[var(--aura-radius)] border-[var(--aura-form-rule)] bg-transparent checkout:min-h-14 checkout:rounded-xl checkout:pb-1.5 checkout:pt-6 ${focusClass}`;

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

/** The posted address. The state is not sent: the server sets it. */
export function readAddressForm(form: HTMLFormElement): Record<string, FormDataEntryValue | null> {
  const data = new FormData(form);
  return Object.fromEntries(
    ["postalCode", "city", "addressType", ...fieldNames].map((name) => [name, data.get(name)]),
  );
}

export type AddressEntry = Readonly<{
  postalCode: string;
  city: string;
  checking: boolean;
  result: PinCheckResult | null;
  changePostalCode: (value: string) => void;
  changeCity: (value: string) => void;
  checkAgain: () => void;
}>;

/**
 * The PIN, the city it fills in and the delivery answer. A sixth digit starts
 * the lookup; a newer PIN cancels an older one. The district replaces the city
 * only while the customer has not typed one of their own.
 */
export function useAddressEntry(
  initial?: Pick<DeliveryAddress, "postalCode" | "city">,
): AddressEntry {
  const [postalCode, setPostalCode] = useState(initial?.postalCode ?? "");
  const [place, setPlace] = useState({ city: initial?.city ?? "", filled: initial?.city ?? "" });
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
    checking,
    result,
    changePostalCode(value) {
      const next = value.replace(/\D/g, "").slice(0, 6);
      if (next === postalCode) return;
      request.current?.abort();
      setPostalCode(next);
      setResult(null);
      setChecking(false);
      if (isPinCode(next)) void check(next);
      else if (next.length === 6) setResult({ kind: "invalid" });
    },
    changeCity(city) {
      setPlace((current) => ({ ...current, city }));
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
  const stateCode = initial && initial.postalCode === entry.postalCode
    ? initial.stateCode
    : newAddressStateCode;
  const pinStatusId = `${id}-pin-status`;

  function describe(name: string, ...others: string[]) {
    const ids = [...others, ...(error?.field === name ? [`${id}-${name}-error`] : [])];
    return {
      "aria-invalid": error?.field === name || undefined,
      "aria-describedby": ids.join(" ") || undefined,
    };
  }
  function fieldError(name: string) {
    return error?.field === name
      ? <p id={`${id}-${name}-error`} className="mt-2 text-sm text-[var(--aura-form-error)]">{error.message}</p>
      : null;
  }
  function textField({ name, label, autoComplete, type, min, max, wide }: TextField) {
    return (
      <div key={name} className={wide ? "relative sm:col-span-2" : "relative"}>
        <label htmlFor={`${id}-${name}`} className={labelClass}>{label}</label>
        <Input
          id={`${id}-${name}`}
          name={name}
          type={type ?? "text"}
          autoComplete={autoComplete}
          defaultValue={initial?.[name] ?? ""}
          required={min !== undefined}
          minLength={min}
          maxLength={max}
          disabled={disabled}
          className={inputClass}
          {...describe(name)}
        />
        {fieldError(name)}
      </div>
    );
  }

  return (
    <div ref={container} className="grid gap-5 checkout:gap-3 sm:grid-cols-2">
      <div className="relative sm:col-span-2">
        <label htmlFor={`${id}-pin`} className={labelClass}>PIN code</label>
        <Input
          id={`${id}-pin`}
          name="postalCode"
          inputMode="numeric"
          autoComplete="postal-code"
          pattern="[1-9][0-9]{5}"
          title="Enter a 6-digit PIN code"
          required
          value={entry.postalCode}
          onChange={(event) => entry.changePostalCode(event.currentTarget.value)}
          disabled={disabled}
          className={`${inputClass} sm:max-w-56 checkout:max-w-none`}
          {...describe("postalCode", pinStatusId)}
        />
        <p id={pinStatusId} role="status" className={`mt-2 min-h-5 text-sm leading-5 ${result?.kind === "outside" ? "text-[var(--aura-form-error)]" : "text-[var(--aura-form-muted)]"}`}>
          {entry.checking
            ? "Checking delivery…"
            : result
              ? pinCheckMessage(result)
              : "We deliver within Telangana. Your PIN fills in the district."}
        </p>
        {result?.kind === "error" ? (
          <Button type="button" variant="outline" onClick={entry.checkAgain} className={`mt-2 min-h-11 rounded-[var(--aura-radius)] border-[var(--aura-form-rule)] bg-transparent px-4 checkout:rounded-xl checkout:text-white checkout:hover:bg-white/10 ${focusClass}`}>
            Check again
          </Button>
        ) : null}
        {fieldError("postalCode")}
      </div>
      <div className="relative">
        <label htmlFor={`${id}-city`} className={labelClass}>City or district</label>
        <Input
          id={`${id}-city`}
          name="city"
          autoComplete="address-level2"
          required
          minLength={2}
          maxLength={120}
          value={entry.city}
          onChange={(event) => entry.changeCity(event.currentTarget.value)}
          disabled={disabled}
          className={inputClass}
          {...describe("city")}
        />
        {fieldError("city")}
      </div>
      <div className="relative">
        <label htmlFor={`${id}-state`} className={labelClass}>State</label>
        <Input id={`${id}-state`} value={indianStateNames[stateCode]} readOnly disabled={disabled} className={`${inputClass} bg-black/5 checkout:bg-white/5`} />
      </div>
      {lineFields.map(textField)}
      {recipientFields.map(textField)}
      <fieldset className="sm:col-span-2" disabled={disabled}>
        <legend className={headingClass}>Address type</legend>
        <div className="flex flex-wrap gap-x-6">
          {addressTypes.map((type) => (
            <label key={type} className="flex min-h-11 min-w-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name="addressType"
                value={type}
                defaultChecked={type === (initial?.addressType ?? "home")}
                className={`size-4 accent-[var(--aura-form-accent)] ${focusClass}`}
              />
              {addressTypeLabels[type]}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
