import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indianStateCodes } from "./indian-states";
import { deliverableStateCodes } from "./schema/commerce";
import {
  resolveDeliverableState,
  unknownStateMessage,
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

describe("serviceability rules (COM-ADR-035, COM-ADR-042)", () => {
  it("delivers to every Indian state and union territory", () => {
    assert.deepEqual([...deliverableStateCodes], [...indianStateCodes]);
    for (const spelling of ["Telangana", "TELANGANA", " telangana ", "TS", "ts", "TG"]) {
      assert.equal(resolveDeliverableState(spelling), "TS", spelling);
    }
    assert.equal(resolveDeliverableState("Andhra Pradesh"), "AP");
    assert.equal(resolveDeliverableState("MH"), "MH");
    for (const spelling of ["", "Telangana State", "IN-TS", "Nepal"]) {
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

  it("keeps the state that is written, never one guessed from the PIN", () => {
    const border = validateServiceabilityRow({ ...valid, postalCode: "507130", state: "Andhra Pradesh" });
    assert.ok(border.ok);
    assert.equal(border.row.stateCode, "AP");
    const unknown = validateServiceabilityRow({ ...valid, state: "Nepal" });
    assert.deepEqual(unknown, { ok: false, errors: [unknownStateMessage] });
  });

  it("reports every problem in a row", () => {
    const result = validateServiceabilityRow({
      postalCode: "050001",
      state: "Nepal",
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
