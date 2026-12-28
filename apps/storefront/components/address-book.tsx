"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Badge } from "@perfume-aura/ui/components/badge";
import { Button } from "@perfume-aura/ui/components/button";
import { Card, CardContent } from "@perfume-aura/ui/components/card";
import { Empty } from "@perfume-aura/ui/components/empty";
import { Label } from "@perfume-aura/ui/components/label";
import { NativeCheckbox } from "@perfume-aura/ui/components/native-choice";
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
import { FormError, FormStatus } from "./form-field";
import { mainActionClass } from "./link-styles";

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

  const nameFor = (address: SavedAddress) => `${address.recipientName}, ${address.addressLine1}`;

  return (
    <div className="grid gap-4">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">
        Saved addresses <span className="font-normal text-muted-foreground">({addresses.length} of {limit})</span>
      </h2>
      <FormStatus>{notice}</FormStatus>
      <FormError>{error}</FormError>

      {addresses.length === 0 && panel?.kind !== "add" ? (
        <Empty className="border"><p className="text-lg font-semibold">No saved addresses yet</p></Empty>
      ) : null}

      <ul className="grid items-start gap-4 md:grid-cols-2">
        {addresses.map((address) => {
          const editId = `address-edit-${address.id}`;
          const deleteId = `address-delete-${address.id}`;
          const isPanel = (kind: "edit" | "delete") => panel?.kind === kind && panel.id === address.id;
          if (isPanel("edit")) {
            return (
              <li key={address.id} className="md:col-span-2">
                <Card className="shadow-none">
                  <CardContent>
                    <h3 className="mb-5 text-lg font-semibold">Edit address</h3>
                    <AddressForm
                      address={address}
                      busy={busy}
                      onCancel={() => close(editId)}
                      onSaved={() => finish("Address updated.")}
                    />
                  </CardContent>
                </Card>
              </li>
            );
          }
          const area = deliveryAreas?.[address.id];
          return (
            <li key={address.id}>
              <Card className="shadow-none">
                <CardContent className="leading-6">
                  <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
                    <span className="min-w-0 break-words">{address.recipientName}</span>
                    <Badge variant="outline">{addressTypeLabels[address.addressType]}</Badge>
                    {address.isDefault ? <Badge variant="secondary">Default</Badge> : null}
                  </h3>
                  <address className="mt-2 not-italic">
                    {addressLines(address).map((line) => <span key={line} className="block break-words">{line}</span>)}
                    <span className="block">{address.phone}{address.alternatePhone ? `, ${address.alternatePhone}` : ""}</span>
                  </address>
                  {area ? (
                    <p className={`mt-2 ${area.deliverable ? "text-muted-foreground" : "text-destructive"}`}>
                      {area.deliverable
                        ? `Delivered ${deliveryDaysLabel(area.minDays, area.maxDays)}`
                        : "We do not deliver here yet. Check the PIN code and state."}
                    </p>
                  ) : null}
                  {isPanel("delete") ? (
                    <div role="group" aria-label={`Delete the address for ${address.recipientName}`} className="mt-4 border-t border-border pt-4">
                      <p>Delete this address?</p>
                      <div className="mt-3 flex flex-wrap gap-3">
                        <Button type="button" autoFocus variant="outline" disabled={busy} focusableWhenDisabled onClick={() => close(deleteId)}>Keep address</Button>
                        <Button type="button" variant="destructive" disabled={busy} focusableWhenDisabled onClick={() => void change(() => sendAddress("DELETE", address.id), "Address deleted.")}>{sending ? "Deleting…" : "Delete address"}</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button id={editId} type="button" variant="outline" disabled={busy} focusableWhenDisabled onClick={() => open({ kind: "edit", id: address.id })}>
                        Edit<span className="sr-only"> address for {nameFor(address)}</span>
                      </Button>
                      <Button id={deleteId} type="button" variant="outline" disabled={busy} focusableWhenDisabled onClick={() => open({ kind: "delete", id: address.id })}>
                        Delete<span className="sr-only"> address for {nameFor(address)}</span>
                      </Button>
                      {!address.isDefault ? (
                        <Button type="button" variant="outline" disabled={busy} focusableWhenDisabled onClick={() => void change(() => sendAddress("PUT", address.id, { ...address, isDefault: true }), "Default address changed.")}>
                          Make default<span className="sr-only">: {nameFor(address)}</span>
                        </Button>
                      ) : null}
                    </div>
                  )}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>

      {panel?.kind === "add" ? (
        <Card role="region" aria-labelledby="address-add-title" className="shadow-none">
          <CardContent>
            <h3 id="address-add-title" className="mb-5 text-lg font-semibold">New address</h3>
            <AddressForm busy={busy} onCancel={() => close("address-add")} onSaved={() => finish("Address saved.")} />
          </CardContent>
        </Card>
      ) : full ? (
        <p className="text-sm leading-6 text-muted-foreground">You have no space left. Delete an address to add another.</p>
      ) : (
        <Button id="address-add" type="button" className={`w-fit ${mainActionClass}`} disabled={busy} focusableWhenDisabled onClick={() => open({ kind: "add" })}>Add an address</Button>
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
        <Label className="mt-2 min-h-12 gap-3 font-normal">
          <NativeCheckbox name="isDefault" disabled={saving} />
          Use as my default address
        </Label>
      ) : null}
      <div className="mt-4 grid gap-4">
        <FormError>{failure}</FormError>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" className={mainActionClass} disabled={saving} focusableWhenDisabled>{saving ? "Saving…" : "Save address"}</Button>
          <Button type="button" variant="outline" className={mainActionClass} disabled={saving} focusableWhenDisabled onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </form>
  );
}
