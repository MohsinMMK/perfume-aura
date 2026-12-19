"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import { Input } from "@perfume-aura/ui/components/input";

type CheckResult =
  | Readonly<{ kind: "deliverable"; postalCode: string; minDays: number; maxDays: number }>
  | Readonly<{ kind: "outside"; postalCode: string }>
  | Readonly<{ kind: "invalid" | "closed" | "error" }>;

const fieldFocus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)] focus-visible:ring-0";

function readResult(postalCode: string, status: number, body: unknown): CheckResult {
  if (status === 404) return { kind: "closed" };
  if (status === 400) return { kind: "invalid" };
  if (status !== 200 || typeof body !== "object" || body === null) return { kind: "error" };
  const { deliverable, minDays, maxDays } = body as Record<string, unknown>;
  if (deliverable === true && typeof minDays === "number" && typeof maxDays === "number") {
    return { kind: "deliverable", postalCode, minDays, maxDays };
  }
  return deliverable === false ? { kind: "outside", postalCode } : { kind: "error" };
}

function resultMessage(result: CheckResult): string {
  switch (result.kind) {
    case "deliverable":
      return result.minDays === result.maxDays
        ? `We deliver to ${result.postalCode} in about ${result.minDays} business ${result.minDays === 1 ? "day" : "days"}.`
        : `We deliver to ${result.postalCode} in ${result.minDays}–${result.maxDays} business days.`;
    case "outside":
      return `We currently deliver within Telangana only, and ${result.postalCode} is not in our delivery area yet.`;
    case "invalid":
      return "Enter a 6-digit PIN code.";
    case "closed":
      return "Delivery checks open with checkout.";
    case "error":
      return "Delivery could not be checked. Try again.";
  }
}

/**
 * "We deliver within Telangana" with a PIN-code check (COM-ADR-035). The
 * answer is only deliverable or not and the business-day range; checkout
 * checks the PIN again before payment.
 */
export function DeliveryPinCheck({ className = "" }: Readonly<{ className?: string }>) {
  const id = useId();
  const inputId = `${id}-pin`;
  const messageId = `${id}-message`;
  const [postalCode, setPostalCode] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = postalCode.trim();
    if (!/^[0-9]{6}$/.test(candidate)) {
      setResult({ kind: "invalid" });
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/delivery/pin-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postalCode: candidate }),
        cache: "no-store",
      });
      setResult(readResult(candidate, response.status, await response.json().catch(() => null)));
    } catch {
      setResult({ kind: "error" });
    } finally {
      setPending(false);
    }
  }

  const invalid = result?.kind === "invalid";
  return (
    <section aria-label="Delivery area" className={`border border-black/20 p-4 text-[var(--aura-ink)] ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.16em]">We deliver within Telangana</p>
      <form className="mt-3" onSubmit={onSubmit} noValidate>
        <label htmlFor={inputId} className="mb-2 block text-xs text-[var(--aura-text-muted-on-ivory)]">Check your PIN code</label>
        <div className="flex gap-2">
          <Input
            id={inputId}
            name="postalCode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={postalCode}
            onChange={(event) => {
              setPostalCode(event.currentTarget.value);
              if (result) setResult(null);
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={result ? messageId : undefined}
            className={`min-h-11 flex-1 rounded-none border-black/25 bg-transparent ${fieldFocus}`}
          />
          <Button type="submit" variant="outline" className={`min-h-11 min-w-11 rounded-none border-black/25 bg-transparent px-4 hover:bg-black/5 ${fieldFocus}`} disabled={pending} focusableWhenDisabled>
            {pending ? "Checking…" : "Check"}
          </Button>
        </div>
        <p id={messageId} role="status" aria-live="polite" className={`mt-2 min-h-5 text-sm ${result?.kind === "deliverable" ? "" : "text-[var(--aura-text-muted-on-ivory)]"}`}>
          {result ? resultMessage(result) : ""}
        </p>
      </form>
    </section>
  );
}
