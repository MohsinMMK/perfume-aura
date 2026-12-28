// Reads a PIN-check answer and words it for the shopper. Shared by the public
// PIN check, checkout and the address book; safe to use in the browser.
import { resolveIndianState, type IndianStateCode } from "@perfume-aura/db/indian-states";

export type PinCheckResult =
  | Readonly<{
    kind: "deliverable";
    postalCode: string;
    minDays: number;
    maxDays: number;
    district: string | null;
    stateCode: IndianStateCode | null;
  }>
  | Readonly<{ kind: "outside"; postalCode: string }>
  | Readonly<{ kind: "invalid" | "closed" | "signed-out" | "error" }>;

export function isPinCode(value: string): boolean {
  return /^[1-9][0-9]{5}$/.test(value);
}

export function readPinCheck(postalCode: string, status: number, body: unknown): PinCheckResult {
  if (status === 404) return { kind: "closed" };
  if (status === 401) return { kind: "signed-out" };
  if (status === 400) return { kind: "invalid" };
  if (status !== 200 || typeof body !== "object" || body === null) return { kind: "error" };
  const { deliverable, minDays, maxDays, district, stateCode } = body as Record<string, unknown>;
  if (deliverable === true && typeof minDays === "number" && typeof maxDays === "number") {
    return {
      kind: "deliverable", postalCode, minDays, maxDays,
      district: typeof district === "string" && district ? district : null,
      stateCode: typeof stateCode === "string" ? resolveIndianState(stateCode) : null,
    };
  }
  return deliverable === false ? { kind: "outside", postalCode } : { kind: "error" };
}

/** "in 2–4 business days", or "in about 1 business day" for a single day. */
export function deliveryDaysLabel(minDays: number, maxDays: number): string {
  return minDays === maxDays
    ? `in about ${minDays} business ${minDays === 1 ? "day" : "days"}`
    : `in ${minDays}–${maxDays} business days`;
}

export function pinCheckMessage(result: PinCheckResult): string {
  switch (result.kind) {
    case "deliverable":
      return `We deliver to ${result.postalCode} ${deliveryDaysLabel(result.minDays, result.maxDays)}.`;
    case "outside":
      return `We do not deliver to ${result.postalCode} yet.`;
    case "invalid":
      return "Enter a 6-digit PIN code.";
    case "closed":
      return "Delivery checks open with checkout.";
    case "signed-out":
      return "Your session ended. Sign in again to continue.";
    case "error":
      return "Delivery could not be checked. Try again.";
  }
}
