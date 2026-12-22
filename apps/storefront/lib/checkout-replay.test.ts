import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CheckoutRestartError,
  CheckoutUserError,
  paymentWindowClosedMessage,
  replayablePaymentSession,
} from "./checkout-replay";

const open = {
  sameCustomer: true,
  sameDetails: true,
  orderStatus: "pending",
  paymentStatus: "pending",
  providerSessionId: "session_1",
  providerOrderExpiresAt: null,
} as const;

function refusal(input: Parameters<typeof replayablePaymentSession>[0]): string {
  try {
    replayablePaymentSession(input);
  } catch (error) {
    if (error instanceof CheckoutRestartError || error instanceof CheckoutUserError) {
      return error.code;
    }
    throw error;
  }
  return "REPLAYED";
}

describe("checkout request replay", () => {
  it("replays an open, bound payment for the same request", () => {
    assert.equal(replayablePaymentSession(open), "session_1");
    assert.equal(replayablePaymentSession({ ...open, paymentStatus: "created" }), "session_1");
  });

  it("keeps the request id while its payment is open but not yet bound", () => {
    assert.equal(refusal({ ...open, providerSessionId: null }), "CHECKOUT_IN_PROGRESS");
    assert.equal(
      refusal({ ...open, paymentStatus: "created", providerSessionId: null }),
      "CHECKOUT_IN_PROGRESS",
    );
  });

  it("keeps the request id when details changed but the earlier payment is still open", () => {
    assert.equal(refusal({ ...open, sameDetails: false }), "CHECKOUT_IN_PROGRESS");
    assert.equal(
      refusal({ ...open, sameDetails: false, providerSessionId: null }),
      "CHECKOUT_IN_PROGRESS",
    );
  });

  it("restarts only once the earlier attempt has finished", () => {
    for (const paymentStatus of ["failed", "cancelled", "succeeded"] as const) {
      assert.equal(refusal({ ...open, paymentStatus }), "CHECKOUT_RESTART");
      assert.equal(refusal({ ...open, paymentStatus, sameDetails: false }), "CHECKOUT_RESTART");
    }
  });

  it("never calls a cancelled order with money on it a finished purchase", () => {
    const succeeded = { ...open, paymentStatus: "succeeded" } as const;
    assert.throws(() => replayablePaymentSession({ ...succeeded, orderStatus: "confirmed" }), /already paid/);
    assert.throws(() => replayablePaymentSession({ ...succeeded, orderStatus: "cancelled" }), /payment goes back to you/);
  });

  it("does not replay a payment session past its provider expiry", () => {
    const now = new Date("2026-12-18T10:15:00Z");
    const expired = { ...open, providerOrderExpiresAt: new Date("2026-12-18T10:15:00Z") };
    const live = { ...open, providerOrderExpiresAt: new Date("2026-12-18T10:15:01Z") };
    assert.equal(replayablePaymentSession(live, now), "session_1");
    for (const input of [
      expired,
      { ...expired, paymentStatus: "created" as const },
      { ...expired, sameDetails: false },
      { ...expired, providerSessionId: null },
    ]) {
      assert.throws(
        () => replayablePaymentSession(input, now),
        (error: unknown) =>
          error instanceof CheckoutUserError &&
          error.code === "CHECKOUT_IN_PROGRESS" &&
          error.message === paymentWindowClosedMessage,
      );
    }
    assert.equal(refusal({ ...expired, paymentStatus: "succeeded" }), "CHECKOUT_RESTART");
    assert.equal(refusal({ ...expired, sameCustomer: false }), "CHECKOUT_RESTART");
  });

  it("never replays another customer's request", () => {
    assert.equal(refusal({ ...open, sameCustomer: false }), "CHECKOUT_RESTART");
  });
});
