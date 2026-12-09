import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAuthorizedMaintenanceRequest } from "./maintenance-authorization";

const secret = "maintenance-secret-that-is-long-enough-123";

function withAuthorization(value: string): Headers {
  return new Headers({ authorization: value });
}

describe("maintenance route authorization", () => {
  it("accepts only the exact bearer secret", () => {
    assert.equal(isAuthorizedMaintenanceRequest(withAuthorization(`Bearer ${secret}`), secret), true);
    assert.equal(isAuthorizedMaintenanceRequest(withAuthorization(`Bearer ${secret}x`), secret), false);
    assert.equal(isAuthorizedMaintenanceRequest(new Headers(), secret), false);
  });

  it("rejects multi-byte input of the same character length without throwing", () => {
    const sameLength = "é".repeat(secret.length);
    assert.equal(sameLength.length, secret.length);
    assert.equal(isAuthorizedMaintenanceRequest(withAuthorization(`Bearer ${sameLength}`), secret), false);
  });

  it("stays closed when the secret is missing or too short", () => {
    assert.equal(isAuthorizedMaintenanceRequest(withAuthorization("Bearer short"), "short"), false);
    assert.equal(isAuthorizedMaintenanceRequest(withAuthorization("Bearer "), undefined), false);
  });
});
