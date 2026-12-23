"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { Input } from "@perfume-aura/ui/components/input";
import { accountInput, accountMuted, accountOutlineAction } from "./account-styles";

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
    <form onSubmit={onSubmit} aria-labelledby="claim-order-title" className="mt-12 grid max-w-xl gap-3 border-t border-black/20 pt-6">
      <h2 id="claim-order-title" className="font-display text-2xl">Add an earlier order</h2>
      <p id="claim-order-hint" className={`text-sm leading-6 ${accountMuted}`}>Have a private order link from an order placed without signing in? It must use the same email as this account.</p>
      <label htmlFor="claim-order-url" className="text-sm font-semibold">Private order link</label>
      <Input id="claim-order-url" name="orderUrl" type="url" aria-describedby="claim-order-hint" required disabled={pending} className={accountInput} />
      <Button type="submit" variant="outline" className={`justify-self-start ${accountOutlineAction}`} disabled={pending} focusableWhenDisabled>{pending ? "Adding…" : "Add order"}</Button>
      <p className="text-sm" role="status">{added ? "Order added to your account." : null}</p>
      {error ? <p className="text-sm text-red-800" role="alert">{error}</p> : null}
    </form>
  );
}
