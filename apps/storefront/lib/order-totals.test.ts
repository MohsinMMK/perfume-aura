import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { approvedDeliveryCharge } from "@perfume-aura/db/delivery-charge";
import { freeDeliveryProgress, isApprovedDeliveryCharge, orderTotals } from "./order-totals";

describe("order totals", () => {
  it("charges ₹99 below ₹2,000 and nothing from ₹2,000 up", () => {
    assert.deepEqual(orderTotals(199_900, approvedDeliveryCharge), {
      subtotalAmountMinor: 199_900, shippingAmountMinor: 9_900, totalAmountMinor: 209_800,
    });
    assert.deepEqual(orderTotals(200_000, approvedDeliveryCharge), {
      subtotalAmountMinor: 200_000, shippingAmountMinor: 0, totalAmountMinor: 200_000,
    });
  });

  it("tells the shopper how much more gives free delivery", () => {
    assert.deepEqual(freeDeliveryProgress(48_000), {
      isFree: false, progress: 0.24, message: "Add ₹1,520 more for free delivery.",
    });
    for (const subtotal of [200_000, 250_000]) {
      assert.deepEqual(freeDeliveryProgress(subtotal), {
        isFree: true, progress: 1, message: "You get free delivery.",
      });
    }
  });

  it("accepts only the approved amounts", () => {
    assert.equal(isApprovedDeliveryCharge(approvedDeliveryCharge), true);
    assert.equal(isApprovedDeliveryCharge({ ...approvedDeliveryCharge, freeShippingThresholdMinor: 99_900 }), false);
    assert.equal(isApprovedDeliveryCharge({ flatShippingAmountMinor: null, freeShippingThresholdMinor: null }), false);
  });
});
