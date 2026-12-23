import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { variantFormSchema } from "@perfume-aura/validators";
import { describePriceChange, formNumber } from "./price-change";

describe("price change confirm step", () => {
  it("names the size, the old price, the new price and where it applies", () => {
    assert.equal(
      describePriceChange({ sizeMl: 50, fromPaise: 48_000, toRupees: 500 }),
      "50 ml: ₹480 → ₹500. This is the price on the website, in shop sales and on new invoices.",
    );
  });

  it("asks nothing when the price stays the same", () => {
    assert.equal(describePriceChange({ sizeMl: 50, fromPaise: 48_000, toRupees: 480 }), null);
    assert.equal(describePriceChange({ sizeMl: 50, fromPaise: 48_000, toRupees: Number.NaN }), null);
  });

  it("never reads an empty price as zero", () => {
    assert.equal(formNumber("480"), 480);
    assert.equal(formNumber("0"), 0);
    for (const empty of ["", " ", null]) assert.ok(Number.isNaN(formNumber(empty)));
    const saved = variantFormSchema.safeParse({ sku: "PA-1", sizeMl: 30, cost: 0, retail: formNumber("") });
    assert.deepEqual(saved.error?.issues.map((issue) => issue.message), ["Enter a price."]);
  });
});
