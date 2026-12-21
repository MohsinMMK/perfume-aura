"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "@perfume-aura/ui/components/button";
import {
  addressLines,
  addressTypeLabels,
  type SavedAddress,
} from "@/lib/delivery-address";
import type { DeliveryAreaResponse } from "@/lib/delivery-serviceability";
import { deliveryDaysLabel } from "@/lib/pin-check-result";
import {
  AddressFields,
  readAddressForm,
  useAddressEntry,
  type AddressFieldError,
} from "./address-fields";

const focusClass = "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)] focus-visible:ring-0";
const outlineClass = `min-h-11 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-4 hover:bg-black/5 ${focusClass}`;
const solidClass = `min-h-12 rounded-[var(--aura-radius)] bg-[var(--aura-ink)] px-6 text-[var(--aura-ivory)] hover:bg-black ${focusClass}`;

type Failure = Readonly<{ message: string; field: string | null }>;

async function sendAddress(method: "POST" | "PUT" | "DELETE", id: string | null, body?: unknown): Promise<Failure | null> {
  try {
    const response = await fetch(`/api/account/addresses${id ? `/${id}` : ""}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.ok) return null;
    const result = await response.json().catch(() => null) as { error?: string; field?: string } | null;
    return { message: result?.error ?? "The address could not be changed. Try again.", field: result?.field ?? null };
  } catch {
    return { message: "The address could not be changed. Check your connection and try again.", field: null };
  }
}

type Panel = Readonly<{ kind: "edit" | "delete"; id: string }> | Readonly<{ kind: "add" }>;

export function AddressBook({
  addresses,
  deliveryAreas,
  limit,
}: Readonly<{
  addresses: readonly SavedAddress[];
  /** Null while delivery checks are closed, so no address is judged. */
  deliveryAreas: Readonly<Record<string, DeliveryAreaResponse>> | null;
  limit: number;
}>) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const busy = sending || refreshing;
  const full = addresses.length >= limit;

  function open(next: Panel) {
    setPanel(next);
    setNotice(null);
    setError(null);
  }

  /** Closes the panel and gives focus back to the button that opened it. */
  function close(openerId: string) {
    flushSync(() => {
      setPanel(null);
      setError(null);
    });
    document.getElementById(openerId)?.focus();
  }

  function finish(message: string) {
    flushSync(() => {
      setPanel(null);
      setNotice(message);
    });
    heading.current?.focus();
    startRefresh(() => router.refresh());
  }

  async function change(send: () => Promise<Failure | null>, done: string) {
    setSending(true);
    setNotice(null);
    setError(null);
    const failure = await send();
    setSending(false);
    if (failure) setError(failure.message);
    else finish(done);
  }

  return (
    <div className="mt-10 max-w-3xl">
      <h2 ref={heading} tabIndex={-1} className="font-display text-3xl outline-none">
        Saved addresses <span className="text-lg text-[var(--aura-text-muted-on-ivory)]">({addresses.length} of {limit})</span>
      </h2>
      <p role="status" className="mt-2 min-h-6 text-sm leading-6">{notice}</p>
      {error ? <p role="alert" className="mt-2 text-sm text-red-800">{error}</p> : null}

      {addresses.length === 0 && panel?.kind !== "add" ? (
        <p className="mt-2 rounded-[var(--aura-radius)] border border-dashed border-black/30 p-6 text-sm leading-6 text-[var(--aura-text-muted-on-ivory)]">
          No saved addresses yet. Add one to choose it at checkout.
        </p>
      ) : null}

      <ul className="mt-4 grid gap-4">
        {addresses.map((address) => {
          const editId = `address-edit-${address.id}`;
          const deleteId = `address-delete-${address.id}`;
          const isPanel = (kind: "edit" | "delete") => panel?.kind === kind && panel.id === address.id;
          if (isPanel("edit")) {
            return (
              <li key={address.id} className="rounded-[var(--aura-radius)] border border-black/20 p-5">
                <h3 className="mb-5 font-display text-2xl">Edit address</h3>
                <AddressForm
                  address={address}
                  busy={busy}
                  onCancel={() => close(editId)}
                  onSaved={() => finish("Address updated.")}
                />
              </li>
            );
          }
          const area = deliveryAreas?.[address.id];
          return (
            <li key={address.id} className="rounded-[var(--aura-radius)] border border-black/20 p-5 text-sm leading-6">
              <h3 className="break-words text-base font-semibold">
                {address.recipientName}
                <span className="font-normal text-[var(--aura-text-muted-on-ivory)]"> · {addressTypeLabels[address.addressType]}{address.isDefault ? " · Default" : ""}</span>
              </h3>
              <address className="mt-1 not-italic">
                {addressLines(address).map((line) => <span key={line} className="block break-words">{line}</span>)}
                <span className="block">{address.phone}{address.alternatePhone ? `, ${address.alternatePhone}` : ""}</span>
              </address>
              {area ? (
                <p className={`mt-1 ${area.deliverable ? "text-[var(--aura-text-muted-on-ivory)]" : "text-red-800"}`}>
                  {area.deliverable
                    ? `Delivered ${deliveryDaysLabel(area.minDays, area.maxDays)}`
                    : "Outside our delivery area. We currently deliver within Telangana only."}
                </p>
              ) : null}
              {isPanel("delete") ? (
                <div role="group" aria-label={`Delete the address for ${address.recipientName}`} className="mt-4 border-t border-black/15 pt-4">
                  <p>Delete this address? Past orders keep their own copy.</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <Button type="button" autoFocus variant="outline" className={outlineClass} disabled={busy} focusableWhenDisabled onClick={() => close(deleteId)}>Keep address</Button>
                    <Button type="button" className={`${solidClass} min-h-11`} disabled={busy} focusableWhenDisabled onClick={() => void change(() => sendAddress("DELETE", address.id), "Address deleted.")}>{sending ? "Deleting…" : "Delete address"}</Button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap gap-3">
                  <Button id={editId} type="button" variant="outline" className={outlineClass} disabled={busy} focusableWhenDisabled onClick={() => open({ kind: "edit", id: address.id })}>
                    Edit<span className="sr-only"> address for {address.recipientName}, {address.addressLine1}</span>
                  </Button>
                  <Button id={deleteId} type="button" variant="outline" className={outlineClass} disabled={busy} focusableWhenDisabled onClick={() => open({ kind: "delete", id: address.id })}>
                    Delete<span className="sr-only"> address for {address.recipientName}, {address.addressLine1}</span>
                  </Button>
                  {!address.isDefault ? (
                    <Button type="button" variant="outline" className={outlineClass} disabled={busy} focusableWhenDisabled onClick={() => void change(() => sendAddress("PUT", address.id, { ...address, isDefault: true }), "Default address changed.")}>
                      Make default<span className="sr-only">: {address.recipientName}, {address.addressLine1}</span>
                    </Button>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {panel?.kind === "add" ? (
        <section aria-labelledby="address-add-title" className="mt-6 rounded-[var(--aura-radius)] border border-black/20 p-5">
          <h3 id="address-add-title" className="mb-5 font-display text-2xl">New address</h3>
          <AddressForm busy={busy} onCancel={() => close("address-add")} onSaved={() => finish("Address saved.")} />
        </section>
      ) : full ? (
        <p className="mt-6 text-sm leading-6 text-[var(--aura-text-muted-on-ivory)]">Your address book is full. Delete an address to add another.</p>
      ) : (
        <Button id="address-add" type="button" className={`mt-6 ${solidClass}`} disabled={busy} focusableWhenDisabled onClick={() => open({ kind: "add" })}>Add an address</Button>
      )}
    </div>
  );
}

function AddressForm({
  address,
  busy,
  onCancel,
  onSaved,
}: Readonly<{
  address?: SavedAddress;
  busy: boolean;
  onCancel: () => void;
  onSaved: () => void;
}>) {
  const entry = useAddressEntry(address);
  const form = useRef<HTMLFormElement>(null);
  // The button that opened this form is gone, so focus moves into it.
  useEffect(() => form.current?.querySelector("input")?.focus(), []);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<AddressFieldError | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || busy) return;
    const target = event.currentTarget;
    const body = {
      ...readAddressForm(target),
      isDefault: address?.isDefault || new FormData(target).get("isDefault") === "on",
    };
    setSaving(true);
    setFailure(null);
    setFieldError(null);
    const result = await sendAddress(address ? "PUT" : "POST", address?.id ?? null, body);
    setSaving(false);
    if (!result) return onSaved();
    if (result.field) setFieldError({ field: result.field, message: result.message });
    else setFailure(result.message);
  }

  return (
    <form ref={form} onSubmit={onSubmit}>
      <AddressFields
        entry={entry}
        initial={address}
        error={fieldError}
        disabled={saving}
      />
      {!address?.isDefault ? (
        <label className="mt-4 flex min-h-12 items-center gap-3 text-sm">
          <input type="checkbox" name="isDefault" disabled={saving} className="size-4 accent-[var(--aura-ink)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)]" />
          Use as my default address
        </label>
      ) : null}
      {failure ? <p role="alert" className="mt-4 text-sm text-red-800">{failure}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="submit" className={solidClass} disabled={saving} focusableWhenDisabled>{saving ? "Saving…" : "Save address"}</Button>
        <Button type="button" variant="outline" className={`${outlineClass} min-h-12`} disabled={saving} focusableWhenDisabled onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
