import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CustomerPhoneTakenError, phoneDigits } from "./customer-workflows";

describe("phoneDigits", () => {
  it("reads one number from every usual spelling", () => {
    for (const phone of [
      "9876543210",
      "98765 43210",
      "098765-43210",
      "+91 98765 43210",
      "+91 (0) 98765 43210",
      "0091 9876543210",
      "919876543210",
    ]) {
      assert.equal(phoneDigits(phone), "9876543210", phone);
    }
  });

  it("does not mistake other numbers for each other", () => {
    assert.equal(phoneDigits("9198765432"), "9198765432", "ten digits that start with 91");
    assert.equal(phoneDigits("+92 300 1234567"), "923001234567");
    assert.notEqual(phoneDigits("9876543211"), phoneDigits("9876543210"));
  });

  it("finds no number where there is none", () => {
    for (const phone of [undefined, null, "", "  ", "none", "-", "0"]) {
      assert.equal(phoneDigits(phone), "");
    }
  });
});

describe("CustomerPhoneTakenError", () => {
  const match = (name: string) => ({ id: name, name, phone: null, city: null, addedOn: "23-Dec-2026" });

  it("names one customer, and does not single one out of several", () => {
    assert.equal(new CustomerPhoneTakenError([match("Asha")]).message, "Asha already has this number");
    assert.equal(
      new CustomerPhoneTakenError([match("Asha"), match("Bilal")]).message,
      "These customers already have this number",
    );
  });
});
