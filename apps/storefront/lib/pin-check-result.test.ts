import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deliveryDaysLabel, isPinCode, pinCheckMessage, readPinCheck } from "./pin-check-result";

describe("PIN check result", () => {
  it("reads a deliverable answer with or without a district", () => {
    const answer = { deliverable: true, minDays: 2, maxDays: 4 };
    assert.deepEqual(readPinCheck("506001", 200, answer), {
      kind: "deliverable", postalCode: "506001", minDays: 2, maxDays: 4, district: null, stateCode: null,
    });
    const signedIn = readPinCheck("560001", 200, { ...answer, district: "Bengaluru", stateCode: "KA" });
    assert.equal(signedIn.kind === "deliverable" && signedIn.stateCode, "KA");
    assert.equal(
      pinCheckMessage(readPinCheck("506001", 200, { ...answer, district: "Warangal" })),
      "We deliver to 506001 in 2–4 business days.",
    );
  });

  it("never reads a failed or malformed answer as deliverable", () => {
    assert.equal(readPinCheck("506001", 200, { deliverable: false, minDays: null, maxDays: null }).kind, "outside");
    assert.equal(readPinCheck("506001", 200, { deliverable: true }).kind, "error");
    assert.equal(readPinCheck("506001", 200, undefined).kind, "error");
    assert.equal(readPinCheck("506001", 503, { deliverable: true, minDays: 1, maxDays: 1 }).kind, "error");
    assert.equal(readPinCheck("506001", 404, null).kind, "closed");
    assert.equal(readPinCheck("506001", 401, null).kind, "signed-out");
    assert.equal(readPinCheck("506001", 400, null).kind, "invalid");
  });

  it("words the day range and recognises a PIN code", () => {
    assert.equal(deliveryDaysLabel(1, 1), "in about 1 business day");
    assert.equal(deliveryDaysLabel(3, 3), "in about 3 business days");
    assert.equal(deliveryDaysLabel(1, 15), "in 1–15 business days");
    assert.deepEqual(["500001", "050001", "50000", "5000011"].map(isPinCode), [true, false, false, false]);
  });
});
