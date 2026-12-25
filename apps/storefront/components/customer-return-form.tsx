"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "@perfume-aura/ui/components/button";
import { FieldError, FieldLegend, FieldSet } from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import { Label } from "@perfume-aura/ui/components/label";
import { FormError, FormField, FormTextarea } from "./form-field";
import { mainActionClass } from "./link-styles";
import { SectionCard } from "./section-card";

type ReturnableItem = Readonly<{ id: string; productName: string; sizeMl: number; quantity: number }>;

const quantityField = "return-quantity:";

export function CustomerReturnForm({
  orderNumber,
  items,
}: Readonly<{ orderNumber: string; items: readonly ReturnableItem[] }>) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLParagraphElement>(null);

  // The button or form that held focus is gone, so focus follows the change.
  useEffect(() => {
    if (submitted) done.current?.focus();
    else if (open) firstField.current?.focus();
  }, [open, submitted]);

  function cancel() {
    flushSync(() => {
      setOpen(false);
      setError(null);
      setItemsError(null);
    });
    opener.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const chosen = items.flatMap((item) => {
      const quantity = Number(formData.get(`${quantityField}${item.id}`) ?? 0);
      return quantity > 0 ? [{ orderItemId: item.id, quantity }] : [];
    });
    setError(null);
    if (chosen.length === 0) {
      setItemsError("Choose at least one item to return.");
      firstField.current?.focus();
      return;
    }
    setItemsError(null);
    setPending(true);
    try {
      const response = await fetch("/api/account/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber,
          reason: String(formData.get("reason") ?? ""),
          customerNotes: String(formData.get("customerNotes") ?? ""),
          items: chosen,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        setError(result?.error ?? "Your return request could not be created.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Your return request could not be created. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (submitted) {
    return (
      <SectionCard title="Return requested">
        <p ref={done} tabIndex={-1} className="text-sm leading-6 outline-none" role="status">We will email you the answer. Do not send anything back yet.</p>
      </SectionCard>
    );
  }

  return (
    <SectionCard title="Return">
      {!open ? (
        <Button ref={opener} type="button" variant="outline" onClick={() => setOpen(true)}>Request a return</Button>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          <FieldSet disabled={pending} className="min-w-0 gap-3">
            <FieldLegend variant="label" className="mb-3">How many are you returning?</FieldLegend>
            {items.map((item, index) => (
              <div key={item.id} className="flex items-center justify-between gap-3">
                <Label htmlFor={`${quantityField}${item.id}`} className="min-w-0 break-words font-normal leading-6">
                  {item.productName}, {item.sizeMl} ml
                </Label>
                <Input
                  ref={index === 0 ? firstField : undefined}
                  id={`${quantityField}${item.id}`}
                  name={`${quantityField}${item.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={item.quantity}
                  step={1}
                  defaultValue={items.length === 1 && item.quantity === 1 ? 1 : 0}
                  required
                  aria-invalid={Boolean(itemsError) || undefined}
                  aria-describedby={itemsError ? "return-items-error" : undefined}
                  className="w-20 shrink-0"
                />
              </div>
            ))}
            {itemsError ? <FieldError id="return-items-error">{itemsError}</FieldError> : null}
          </FieldSet>
          <FormField
            id="return-reason"
            name="reason"
            label="Reason"
            minLength={5}
            maxLength={240}
            required
            disabled={pending}
            hint="Damaged or wrong item? Within 48 hours of delivery, email photos of the product and packaging, with your order number, to support@perfumeaura.com."
          />
          <FormTextarea id="return-notes" name="customerNotes" label="Details (optional)" maxLength={2000} disabled={pending} />
          <FormError>{error}</FormError>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" className={mainActionClass} disabled={pending} focusableWhenDisabled={pending}>{pending ? "Sending…" : "Send request"}</Button>
            <Button type="button" variant="outline" className={mainActionClass} disabled={pending} onClick={cancel}>Cancel</Button>
          </div>
        </form>
      )}
    </SectionCard>
  );
}
