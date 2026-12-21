import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatOrderDate, formatOrderTime } from "./order-time";

describe("order time", () => {
  it("shows India Standard Time, not UTC", () => {
    const at = new Date("2026-12-21T20:00:00.000Z");
    assert.match(formatOrderDate(at), /^22 Dec 2026$/u);
    assert.match(formatOrderTime(at), /^22 Dec 2026, 1:30\s?am$/iu);
  });
});
