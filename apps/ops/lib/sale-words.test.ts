import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { saleAvailability } from "./sale-words";

const item = {
  productId: "p1", finishedAvailable: 0, canMake: 0, limitedBy: null, blocker: null,
} as const;

describe("sale availability words", () => {
  it("says how many are ready and how many more can be made", () => {
    assert.deepEqual(saleAvailability({ ...item, finishedAvailable: 3, canMake: 5, limitedBy: "oil" }), {
      quantity: 8, words: "3 ready · can make 5 more", fix: null,
    });
  });

  it("names the missing part and links to the fix", () => {
    const noBottle = saleAvailability({ ...item, blocker: "Link a 50 ml bottle" });
    assert.equal(noBottle.words, "Cannot be sold: no 50 ml bottle linked");
    assert.equal(noBottle.fix?.href, "/series");
    assert.equal(noBottle.quantity, 0);
    assert.equal(saleAvailability({ ...item, blocker: "Not in a series" }).fix?.href, "/products/p1");
    assert.equal(saleAvailability({ ...item, limitedBy: "box" }).words, "Cannot be sold: no boxes left");
    assert.equal(
      saleAvailability({ ...item, finishedAvailable: 2, limitedBy: "oil" }).words,
      "2 ready · cannot make more: no oil left",
    );
  });

  it("never counts bottles held for online orders as ready", () => {
    assert.equal(saleAvailability({ ...item, finishedAvailable: -1, canMake: 2 }).quantity, 2);
  });
});
