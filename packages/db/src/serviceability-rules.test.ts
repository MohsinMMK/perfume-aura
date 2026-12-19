import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deliverableStateCodes } from "./schema/commerce";
import {
  outsideDeliveryAreaMessage,
  resolveDeliverableState,
  validateServiceabilityRow,
} from "./serviceability-rules";

const valid = {
  postalCode: "500001",
  state: "Telangana",
  district: " Hyderabad ",
  courier: "Shiprocket",
  minDays: "2",
  maxDays: "4",
} as const;

describe("serviceability rules (COM-ADR-035)", () => {
  it("delivers within Telangana only, stored as TS", () => {
    assert.deepEqual([...deliverableStateCodes], ["TS"]);
    for (const spelling of ["Telangana", "TELANGANA", " telangana ", "TS", "ts", "TG"]) {
      assert.equal(resolveDeliverableState(spelling), "TS", spelling);
    }
    for (const spelling of ["Andhra Pradesh", "AP", "Maharashtra", "MH", "", "Telangana State", "IN-TS"]) {
      assert.equal(resolveDeliverableState(spelling), null, spelling);
    }
  });

  it("normalizes a valid row", () => {
    assert.deepEqual(validateServiceabilityRow(valid), {
      ok: true,
      row: {
        postalCode: "500001",
        stateCode: "TS",
        district: "Hyderabad",
        courier: "shiprocket",
        deliveryMinBusinessDays: 2,
        deliveryMaxBusinessDays: 4,
      },
    });
    const manual = validateServiceabilityRow({ ...valid, district: "", courier: "manual", minDays: "1", maxDays: "15" });
    assert.ok(manual.ok);
    assert.equal(manual.row.district, null);
    assert.equal(manual.row.courier, "manual");
  });

  it("refuses a PIN outside Telangana even when it starts with 50", () => {
    const result = validateServiceabilityRow({ ...valid, postalCode: "507001", state: "Andhra Pradesh" });
    assert.deepEqual(result, { ok: false, errors: [outsideDeliveryAreaMessage] });
  });

  it("reports every problem in a row", () => {
    const result = validateServiceabilityRow({
      postalCode: "050001",
      state: "Karnataka",
      district: "x".repeat(121),
      courier: "india post",
      minDays: "5",
      maxDays: "3",
    });
    assert.equal(result.ok, false);
    assert.equal(result.ok ? 0 : result.errors.length, 5);
  });

  it("refuses day ranges outside 1..15 and non-integers", () => {
    for (const [minDays, maxDays] of [["0", "3"], ["3", "16"], ["4", "2"], ["2.5", "4"], ["", "4"], ["two", "4"], ["-1", "4"]]) {
      const result = validateServiceabilityRow({ ...valid, minDays, maxDays });
      assert.equal(result.ok, false, `${minDays}..${maxDays}`);
    }
  });

  it("refuses retired and unknown couriers", () => {
    for (const courier of ["delhivery", "india_post", "", "shiprocket express"]) {
      assert.equal(validateServiceabilityRow({ ...valid, courier }).ok, false, courier);
    }
  });
});
