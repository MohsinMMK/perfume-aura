import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { checkoutTaxTreatments, isCheckoutTaxTreatment } from "./tax-treatment";

describe("checkout tax treatments", () => {
  it("accepts only the two reviewed treatments", () => {
    for (const treatment of checkoutTaxTreatments) assert.equal(isCheckoutTaxTreatment(treatment), true);
    for (const other of [null, undefined, "", " ", "no_tax", "NO_TAX_COLLECTED_OWNER_APPROVED"]) {
      assert.equal(isCheckoutTaxTreatment(other), false, String(other));
    }
  });

  it("matches the list the payment binding routine enforces", async () => {
    const migration = await readFile(new URL("../drizzle/0025_no_gst_checkout.sql", import.meta.url), "utf8");
    const list = /tax_treatment IN \(([^)]*)\)\) IS NOT TRUE/.exec(migration)?.[1] ?? "";
    assert.deepEqual([...list.matchAll(/'([^']+)'/g)].map((match) => match[1]), [...checkoutTaxTreatments]);
  });
});
