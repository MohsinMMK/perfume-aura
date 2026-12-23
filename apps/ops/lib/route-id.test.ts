import assert from "node:assert/strict";
import { test } from "node:test";
import { isRecordId } from "./route-id";

test("only a record id reaches the database from an address", () => {
  assert.equal(isRecordId("3f2b8a10-6c1d-4e5f-9a7b-0c1d2e3f4a5b"), true);
  for (const value of ["", "new", "3f2b8a10", "3f2b8a10-6c1d-4e5f-9a7b-0c1d2e3f4a5b'"]) {
    assert.equal(isRecordId(value), false, value);
  }
});
