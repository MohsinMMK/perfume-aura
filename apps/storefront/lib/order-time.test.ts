import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatOrderTime } from "./order-time";

describe("order time", () => {
  it("shows India Standard Time, not UTC", () => {
    const at = new Date("2026-12-21T20:00:00.000Z");
    assert.equal(formatOrderTime(at), at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }));
    assert.match(formatOrderTime(at), /22\/12\/2026/u);
    assert.match(formatOrderTime(at), /1:30:00\s?am/iu);
  });
});
