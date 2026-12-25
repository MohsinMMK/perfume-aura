"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { FormError, FormField, FormStatus } from "./form-field";
import { SectionCard } from "./section-card";

export function ClaimOrderForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setAdded(false);
    setError(null);
    const orderUrl = String(new FormData(event.currentTarget).get("orderUrl") ?? "").trim();
    const orderToken = orderUrl.split("/").filter(Boolean).at(-1) ?? "";
    try {
      const response = await fetch("/api/account/claim-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderToken }) });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "The order could not be added. Please try again.");
        return;
      }
      setAdded(true);
      router.refresh();
    } catch {
      setError("The order could not be added. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <SectionCard title="Add an earlier order">
      <form onSubmit={onSubmit} className="grid max-w-xl gap-4">
        <p id="claim-order-hint" className="text-sm leading-6 text-muted-foreground">Ordered without signing in? Paste your order link. It must use the same email as this account.</p>
        <FormField id="claim-order-url" name="orderUrl" type="url" label="Order link" aria-describedby="claim-order-hint" required disabled={pending} />
        <FormStatus>{added ? "Order added to your account." : null}</FormStatus>
        <FormError>{error}</FormError>
        <Button type="submit" variant="outline" className="justify-self-start" disabled={pending} focusableWhenDisabled>{pending ? "Adding…" : "Add order"}</Button>
      </form>
    </SectionCard>
  );
}
