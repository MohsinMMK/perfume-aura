import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CheckoutRestartError,
  CheckoutUserError,
  replayablePaymentSession,
} from "./checkout-replay";

const open = {
  sameCustomer: true,
  sameDetails: true,
  paymentStatus: "pending",
  providerSessionId: "session_1",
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

  it("never replays another customer's request", () => {
    assert.equal(refusal({ ...open, sameCustomer: false }), "CHECKOUT_RESTART");
  });
});
