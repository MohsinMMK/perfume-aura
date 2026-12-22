"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import { Textarea } from "@perfume-aura/ui/components/textarea";
import { accountOutlineAction, accountSolidAction } from "./account-styles";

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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const chosen = items.flatMap((item) => {
      const quantity = Number(formData.get(`${quantityField}${item.id}`) ?? 0);
      return quantity > 0 ? [{ orderItemId: item.id, quantity }] : [];
    });
    if (chosen.length === 0) {
      setError("Choose at least one item to return.");
      return;
    }
    setPending(true);
    setError(null);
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
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Your return request could not be created.");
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
    return <p className="text-sm" role="status">Return requested. We will check it and email you the answer. Please do not send anything back yet.</p>;
  }
  if (!open) {
    return <Button type="button" variant="outline" className="min-h-12 w-full rounded-[var(--aura-radius)] border-black/25 bg-transparent" onClick={() => setOpen(true)}>Request a return</Button>;
  }

  return (
    <form onSubmit={submit} className="rounded-[var(--aura-radius)] border border-black/20 p-5">
      <h2 className="font-display text-2xl">Request a return</h2>
      <FieldGroup className="mt-4 gap-4">
        <fieldset disabled={pending} className="min-w-0">
          <legend className="text-sm font-medium">How many are you returning?</legend>
          {items.map((item) => (
            <div key={item.id} className="mt-3 flex items-center justify-between gap-3">
              <label htmlFor={`${quantityField}${item.id}`} className="min-w-0 break-words text-sm">
                {item.productName}, {item.sizeMl} ml
              </label>
              <Input
                id={`${quantityField}${item.id}`}
                name={`${quantityField}${item.id}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={item.quantity}
                step={1}
                defaultValue={items.length === 1 && item.quantity === 1 ? 1 : 0}
                required
                className="min-h-12 w-20 shrink-0 rounded-[var(--aura-radius)] border-black/25 bg-transparent"
              />
            </div>
          ))}
        </fieldset>
        <Field data-disabled={pending || undefined}>
          <FieldLabel htmlFor="return-reason">Reason</FieldLabel>
          <Input id="return-reason" name="reason" minLength={5} maxLength={240} required disabled={pending} className="min-h-12 rounded-[var(--aura-radius)] border-black/25 bg-transparent" />
          <FieldDescription>We check every request before approving it. For a damaged or wrong item, tell us within 48 hours of delivery and email photos of the product and packaging to support@perfumeaura.com with your order number.</FieldDescription>
        </Field>
        <Field data-disabled={pending || undefined} data-invalid={Boolean(error) || undefined}>
          <FieldLabel htmlFor="return-notes">Details (optional)</FieldLabel>
          <Textarea id="return-notes" name="customerNotes" maxLength={2000} disabled={pending} aria-invalid={Boolean(error) || undefined} className="min-h-24 rounded-[var(--aura-radius)] border-black/25 bg-transparent" />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
      </FieldGroup>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="submit" className={accountSolidAction} disabled={pending} focusableWhenDisabled={pending}>{pending ? "Submitting…" : "Submit request"}</Button>
        <Button type="button" variant="outline" className={`${accountOutlineAction} min-h-12`} disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
