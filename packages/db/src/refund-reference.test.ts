import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  CASHFREE_REFUND_ID_MAX_LENGTH,
  CASHFREE_REFUND_STATUSES,
  cashfreeRefundReference,
  isCashfreeRefundOpen,
} from "./refund-reference";

test("a refund reference fits Cashfree's limit and is stable for one key", () => {
  const key = randomUUID();
  const reference = cashfreeRefundReference(key);
  assert.match(reference, /^refund[0-9a-f]{32}$/);
  assert.ok(reference.length <= CASHFREE_REFUND_ID_MAX_LENGTH);
  assert.equal(cashfreeRefundReference(key.toUpperCase()), reference);
  assert.notEqual(cashfreeRefundReference(randomUUID()), reference);
});

test("a key that is not a UUID is refused", () => {
  for (const key of ["", "refund-1", "a".repeat(36)]) {
    assert.throws(() => cashfreeRefundReference(key), /must be a UUID/);
  }
});

test("a refund awaiting approval stays open and a rejected one does not", () => {
  assert.deepEqual(
    CASHFREE_REFUND_STATUSES.filter(isCashfreeRefundOpen),
    ["PENDING", "PENDING_APPROVAL", "ONHOLD"],
  );
});
