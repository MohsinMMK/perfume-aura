"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "@perfume-aura/ui/components/button";
import { Field, FieldLabel } from "@perfume-aura/ui/components/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@perfume-aura/ui/components/native-select";
import { fieldLabelClass, FormError, FormField, FormTextarea } from "./form-field";
import { mainActionClass } from "./link-styles";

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
    return <p ref={done} tabIndex={-1} className="mt-3 outline-none" role="status">Thank you. We check reviews before they appear.</p>;
  }

  if (!open) {
    return <Button ref={opener} type="button" variant="outline" className="mt-3" onClick={() => setOpen(true)}>Review<span className="sr-only"> {productName}</span></Button>;
  }

  return (
    <form onSubmit={submit} aria-label={`Review ${productName}`} className="mt-4 grid gap-4">
      <Field className="relative" data-disabled={pending || undefined}>
        <FieldLabel htmlFor={`review-rating-${orderItemId}`} className={fieldLabelClass}>Rating</FieldLabel>
        <NativeSelect ref={rating} id={`review-rating-${orderItemId}`} name="rating" defaultValue="5" disabled={pending} className="w-full [&>select]:pb-1.5 [&>select]:pt-6">
          {[5, 4, 3, 2, 1].map((rating) => <NativeSelectOption key={rating} value={rating}>{rating} out of 5</NativeSelectOption>)}
        </NativeSelect>
      </Field>
      <FormField id={`review-title-${orderItemId}`} name="title" label="Title (optional)" maxLength={160} disabled={pending} />
      <FormTextarea id={`review-body-${orderItemId}`} name="body" label="Your review" minLength={10} maxLength={2000} required disabled={pending} />
      <FormError>{error}</FormError>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className={mainActionClass} disabled={pending} focusableWhenDisabled={pending}>{pending ? "Sending…" : "Send review"}</Button>
        <Button type="button" variant="outline" className={mainActionClass} disabled={pending} onClick={cancel}>Cancel</Button>
      </div>
    </form>
  );
}
