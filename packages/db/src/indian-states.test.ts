import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indianStateCodes, indianStateNames, indianStateOptions, resolveIndianState } from "./indian-states";

describe("Indian states", () => {
  it("names every stored code once, in name order for a list", () => {
    assert.deepEqual(Object.keys(indianStateNames).sort(), [...indianStateCodes].sort());
    assert.equal(new Set(Object.values(indianStateNames)).size, 36);
    assert.equal(indianStateOptions.length, 36);
    assert.deepEqual(indianStateOptions[0], { value: "AN", label: "Andaman and Nicobar Islands" });
    assert.deepEqual(indianStateOptions.at(-1), { value: "WB", label: "West Bengal" });
  });

  it("reads each state by its code and its name", () => {
    for (const code of indianStateCodes) {
      assert.equal(resolveIndianState(code), code);
      assert.equal(resolveIndianState(` ${indianStateNames[code].toUpperCase()} `), code);
    }
  });

  it("reads older codes and the spellings India Post uses", () => {
    for (const [spelling, code] of [
      ["TG", "TS"], ["OR", "OD"], ["ORISSA", "OD"], ["CHATTISGARH", "CG"], ["PONDICHERRY", "PY"],
      ["JAMMU & KASHMIR", "JK"], ["ANDAMAN&NICOBAR  ISLANDS", "AN"], ["NCT OF DELHI", "DL"],
      ["DAMAN AND DIU", "DH"], ["THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU", "DH"],
    ] as const) assert.equal(resolveIndianState(spelling), code, spelling);
  });

  it("never guesses", () => {
    for (const spelling of ["", "NA", "Telangana State", "IN-TS", "Punjab, Pakistan", "constructor"]) {
      assert.equal(resolveIndianState(spelling), null, spelling);
    }
  });
});
