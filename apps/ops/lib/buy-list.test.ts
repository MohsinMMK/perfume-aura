import assert from "node:assert/strict";
import { test } from "node:test";
import { bottleStatus, canMakeReason, signedQty } from "./bottle-status";
import { buyGroups } from "./buy-list";
import { suggestItemCode } from "./slug";

const supply = {
  id: "s1",
  kind: "bottle" as const,
  name: "Round 50",
  sizeMl: 50,
  quantityOnHand: 12,
  reservedQuantity: 4,
  reorderLevel: 20,
  status: "active" as const,
  version: 0,
  isLow: true,
};

test("What to buy groups in buying order, counts what is free, and says how short", () => {
  const groups = buyGroups(
    {
      supplies: [supply, { ...supply, id: "s2", kind: "base", name: "Base", sizeMl: null, quantityOnHand: 1500, reservedQuantity: 0, reorderLevel: 5000 }],
      oil: [{ productId: "p1", productName: "Night Oud", seriesName: "Signature", availableMl: 200, reorderLevelMl: 200 }],
    },
    [{ variantId: "v1", productId: "p2", productName: "Rose", sizeMl: 30, free: 1, reorderLevel: 3 }],
  );
  assert.deepEqual(groups.map((group) => group.title), ["Oil", "Base", "Empty bottles", "Ready bottles low"]);
  const [oil, base, bottles, ready] = groups.map((group) => group.rows[0]!);
  assert.equal(oil!.short, "At the level");
  assert.deepEqual([base!.free, base!.reorderAt, base!.short], ["1.5 L", "5 L", "3.5 L"]);
  assert.deepEqual([bottles!.free, bottles!.short], ["8", "12"]);
  assert.equal(ready!.short, "2");
  assert.deepEqual(
    [oil, base].map((row) => (row!.action.kind === "link" ? row!.action.href : null)),
    ["/stock/oil?add=p1", "/stock/supplies?add=s2"],
  );
});

test("an empty shelf is only a problem when it is low or cannot be refilled", () => {
  const size = { isActive: true, isLow: false, quantityOnHand: 0, canMake: 5 };
  assert.equal(bottleStatus(size).label, "Made when sold");
  assert.equal(bottleStatus({ ...size, canMake: 0 }).label, "Cannot be made");
  assert.equal(bottleStatus({ ...size, isLow: true }).label, "None left");
  assert.equal(bottleStatus({ ...size, isLow: true, quantityOnHand: 1 }).label, "Low");
  assert.equal(bottleStatus({ ...size, quantityOnHand: 9 }).label, "In stock");
  assert.equal(bottleStatus({ ...size, isActive: false, isLow: true }).label, "Archived");
});

test("can make says what stops it, and changes show their direction", () => {
  assert.equal(canMakeReason({ blocker: "Link a 50 ml bottle", canMake: 0, limitedBy: null }), "Link a 50 ml bottle");
  assert.equal(canMakeReason({ blocker: null, canMake: 3, limitedBy: "oil" }), "Oil runs out first");
  assert.equal(signedQty(4), "+4");
  assert.equal(signedQty(-4), "-4");
});

test("an item code is made from the name and size", () => {
  assert.equal(suggestItemCode("Night Oud", 50), "PA-NIGOUD-50");
  assert.equal(suggestItemCode("عود", 30), "PA-NEW-30");
});
