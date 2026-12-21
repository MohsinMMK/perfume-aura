import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { orderTotals } from "./order-totals";

const policy = { flatShippingAmountMinor: 9_900, freeShippingThresholdMinor: 99_900 };

describe("order totals", () => {
  it("charges flat delivery below the threshold and nothing from it up", () => {
    assert.deepEqual(orderTotals(99_899, policy), {
      subtotalAmountMinor: 99_899, shippingAmountMinor: 9_900, totalAmountMinor: 109_799,
    });
    assert.deepEqual(orderTotals(99_900, policy), {
      subtotalAmountMinor: 99_900, shippingAmountMinor: 0, totalAmountMinor: 99_900,
    });
  });
});
