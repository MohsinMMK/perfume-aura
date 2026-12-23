import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextSort, parseSort, sortDirection } from "./table-sort";

describe("table sort", () => {
  it("accepts only the columns of that list, either way round", () => {
    assert.equal(parseSort("invoices", "total"), "total");
    assert.equal(parseSort("invoices", "-total"), "-total");
    for (const raw of [undefined, "", "-", "--total", "owed", "total desc", ["total"]]) {
      assert.equal(parseSort("invoices", raw), undefined);
    }
  });

  it("starts a column in its first order and then turns it round", () => {
    assert.equal(nextSort(undefined, "name"), "name");
    assert.equal(nextSort("name", "name"), "-name");
    assert.equal(nextSort("-name", "name"), "name");
    assert.equal(nextSort("name", "total", "descending"), "-total");
    assert.equal(nextSort("-total", "total", "descending"), "total");
  });

  it("names the order of the sorted column only", () => {
    assert.equal(sortDirection("-total", "total"), "descending");
    assert.equal(sortDirection("total", "total"), "ascending");
    assert.equal(sortDirection("-total", "paid"), undefined);
  });
});
