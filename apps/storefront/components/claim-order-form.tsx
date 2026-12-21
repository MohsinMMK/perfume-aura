"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { Input } from "@perfume-aura/ui/components/input";
import { accountInput, accountMuted, accountOutlineAction } from "./account-styles";

export function ClaimOrderForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    const orderUrl = String(new FormData(event.currentTarget).get("orderUrl") ?? "").trim();
    const orderToken = orderUrl.split("/").filter(Boolean).at(-1) ?? "";
    try {
      const response = await fetch("/api/account/claim-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderToken }) });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Claim failed");
      setMessage("Order added to your account.");
      router.refresh();
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "Order could not be claimed.");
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
      <p className="text-sm" role="status">{message}</p>
    </form>
  );
}
