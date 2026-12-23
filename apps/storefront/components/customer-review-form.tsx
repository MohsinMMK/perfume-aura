"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "@perfume-aura/ui/components/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@perfume-aura/ui/components/field";
import { Input } from "@perfume-aura/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@perfume-aura/ui/components/native-select";
import { Textarea } from "@perfume-aura/ui/components/textarea";
import { accountOutlineAction, accountSolidAction } from "./account-styles";

export function CustomerReviewForm({
  orderItemId,
  productName,
}: Readonly<{
  orderItemId: string;
  productName: string;
}>) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const rating = useRef<HTMLSelectElement>(null);
  const done = useRef<HTMLParagraphElement>(null);

  // The button or form that held focus is gone, so focus follows the change.
  useEffect(() => {
    if (submitted) done.current?.focus();
    else if (open) rating.current?.focus();
  }, [open, submitted]);

  function cancel() {
    flushSync(() => {
      setOpen(false);
      setError(null);
    });
    opener.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const formData = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/account/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderItemId,
          rating: Number(formData.get("rating")),
          title: String(formData.get("title") ?? ""),
          body: String(formData.get("body") ?? ""),
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        setError(result?.error ?? "Your review could not be submitted.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Your review could not be submitted. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (submitted) {
    return <p ref={done} tabIndex={-1} className="mt-3 text-sm outline-none" role="status">Thank you. Your review is awaiting moderation.</p>;
  }

  if (!open) {
    return <Button ref={opener} type="button" variant="outline" size="sm" className="mt-3 min-h-11 rounded-[var(--aura-radius)] border-black/25 bg-transparent" onClick={() => setOpen(true)}>Review this item</Button>;
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-[var(--aura-radius)] border border-black/20 p-4">
      <p className="font-semibold">Review {productName}</p>
      <FieldGroup className="mt-4 gap-4">
        <Field data-disabled={pending || undefined}>
          <FieldLabel htmlFor={`review-rating-${orderItemId}`}>Rating</FieldLabel>
          <NativeSelect ref={rating} id={`review-rating-${orderItemId}`} name="rating" defaultValue="5" disabled={pending} className="w-full [&>select]:min-h-12 [&>select]:text-base">
            {[5, 4, 3, 2, 1].map((rating) => <NativeSelectOption key={rating} value={rating}>{rating} out of 5</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <Field data-disabled={pending || undefined}>
          <FieldLabel htmlFor={`review-title-${orderItemId}`}>Title (optional)</FieldLabel>
          <Input id={`review-title-${orderItemId}`} name="title" maxLength={160} disabled={pending} className="min-h-12 rounded-[var(--aura-radius)] border-black/25 bg-transparent" />
        </Field>
        <Field data-disabled={pending || undefined}>
          <FieldLabel htmlFor={`review-body-${orderItemId}`}>Your review</FieldLabel>
          <Textarea id={`review-body-${orderItemId}`} name="body" minLength={10} maxLength={2000} required disabled={pending} className="min-h-28 rounded-[var(--aura-radius)] border-black/25 bg-transparent" />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
      </FieldGroup>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="submit" className={accountSolidAction} disabled={pending} focusableWhenDisabled={pending}>{pending ? "Submitting…" : "Submit review"}</Button>
        <Button type="button" variant="outline" className={`${accountOutlineAction} min-h-12`} disabled={pending} onClick={cancel}>Cancel</Button>
      </div>
    </form>
  );
}
