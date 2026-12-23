import assert from "node:assert/strict";
import { it } from "node:test";
import { startMaintenanceBudget } from "./maintenance-budget";

it("runs out only after the time given", (context) => {
  let now = 1_000;
  context.mock.method(performance, "now", () => now);
  const isOutOfTime = startMaintenanceBudget(500);
  assert.equal(isOutOfTime(), false);
  now = 1_499;
  assert.equal(isOutOfTime(), false);
  now = 1_500;
  assert.equal(isOutOfTime(), true);
});
