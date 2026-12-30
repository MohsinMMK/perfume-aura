import { CASHFREE_REFUND_STATUSES } from "@perfume-aura/db";
import { z } from "zod";

const responseSchema = z.object({
  cf_refund_id: z.union([z.string(), z.number()]).transform(String),
  refund_status: z.enum(CASHFREE_REFUND_STATUSES),
  refund_arn: z.string().nullish(),
});

const errorSchema = z.object({ code: z.string().min(1).max(100) });

/** Cashfree refused the request and confirms it has no such refund: no money moves. */
export class CashfreeRefundRefusedError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`Cashfree refused the refund: ${code}`);
    this.name = "CashfreeRefundRefusedError";
    this.code = code;
  }
}

/** Timeouts, conflicts and rate limits say nothing about whether Cashfree has the refund. */
const UNDECIDED_STATUSES = new Set([408, 409, 425, 429]);

function refundConfiguration() {
  const mode = process.env.CASHFREE_ENV;
  const clientId = process.env.CASHFREE_CLIENT_ID;
  const clientSecret = process.env.CASHFREE_CLIENT_SECRET;
  if ((mode !== "sandbox" && mode !== "production") || !clientId || !clientSecret) return null;
  return { mode, clientId, clientSecret };
}

/** Whether Ops can send refunds, checked before an order change promises one. */
export function isCashfreeRefundConfigured(): boolean {
  return refundConfiguration() !== null;
}

export async function requestCashfreeRefund(input: Readonly<{
  providerOrderId: string;
  refundId: string;
  idempotencyKey: string;
  amountMinor: number;
  reason: string;
}>): Promise<z.infer<typeof responseSchema>> {
  const configuration = refundConfiguration();
  if (!configuration) throw new Error("Cashfree refund configuration is unavailable");
  const { mode, clientId, clientSecret } = configuration;
  const baseUrl = mode === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";
  const refundsUrl = `${baseUrl}/orders/${encodeURIComponent(input.providerOrderId)}/refunds`;
  const authentication = {
    "x-api-version": "2026-01-01",
    "x-client-id": clientId,
    "x-client-secret": clientSecret,
  };
  const response = await fetch(refundsUrl, {
    method: "POST",
    headers: {
      ...authentication,
      "Content-Type": "application/json",
      "x-idempotency-key": input.idempotencyKey,
      "x-request-id": input.idempotencyKey,
    },
    body: JSON.stringify({
      refund_amount: Number((input.amountMinor / 100).toFixed(2)),
      refund_id: input.refundId,
      refund_note: input.reason,
      refund_speed: "STANDARD",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => undefined);
  if (!response.ok) {
    const refusal = errorSchema.safeParse(payload);
    if (response.status >= 400 && response.status < 500 && !UNDECIDED_STATUSES.has(response.status) && refusal.success) {
      // An earlier try whose answer was lost may have worked, so ask before calling it refused.
      const lookup = await fetch(`${refundsUrl}/${encodeURIComponent(input.refundId)}`, {
        headers: authentication,
        signal: AbortSignal.timeout(15_000),
      });
      const missing = errorSchema.safeParse(await lookup.json().catch(() => undefined));
      if (lookup.status === 404 && missing.success && missing.data.code === "refund_not_found") {
        throw new CashfreeRefundRefusedError(refusal.data.code);
      }
    }
    throw new Error(`Cashfree refund request failed with status ${response.status}`);
  }
  return responseSchema.parse(Array.isArray(payload) ? payload[0] : payload);
}
