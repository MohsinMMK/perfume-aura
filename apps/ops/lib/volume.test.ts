import assert from "node:assert/strict";
import test from "node:test";
import { formatKgBottles, formatVolume } from "./volume";

test("shows ml below a litre and litres from there up", () => {
  assert.equal(formatVolume(0), "0 ml");
  assert.equal(formatVolume(999), "999 ml");
  assert.equal(formatVolume(1000), "1 L");
  assert.equal(formatVolume(2450), "2.45 L");
  assert.equal(formatVolume(-1500), "-1.5 L");
});

test("never rounds a shelf up", () => {
  assert.equal(formatVolume(1999), "1.99 L");
  assert.equal(formatKgBottles(1990), "1.9 × 1 kg");
});

test("counts part bottles from ml", () => {
  assert.equal(formatKgBottles(2500), "2.5 × 1 kg");
  assert.equal(formatKgBottles(0), "0 × 1 kg");
});
