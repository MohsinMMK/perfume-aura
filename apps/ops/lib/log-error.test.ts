import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { errorFacts } from "./log-error";

describe("errorFacts", () => {
  it("keeps the database code and drops the message, cause and values", () => {
    const cause = Object.assign(new Error("Key (phone)=(9876543210) exists"), {
      code: "23505",
      constraint: "customers_phone_unique",
      detail: "Asha 9876543210",
    });
    const error = Object.assign(new Error("Failed query\nparams: Asha,9876543210", { cause }), {
      params: ["Asha", "9876543210"],
    });
    const facts = errorFacts(error);
    assert.equal(facts.code, "23505");
    assert.equal(facts.constraint, "customers_phone_unique");
    assert.match(facts.at ?? "", /^at /);
    assert.doesNotMatch(JSON.stringify(facts), /Asha|9876543210/);
  });

  it("names a thrown value that is not an error", () => {
    assert.deepEqual(errorFacts("9876543210"), { name: "UnknownError" });
  });
});
