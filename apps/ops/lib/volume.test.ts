import assert from "node:assert/strict";
import test from "node:test";
import { formatExactVolume, formatKgBottles, formatVolume, parseVolume } from "./volume";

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

test("shows every ml when counting", () => {
  assert.equal(formatExactVolume(455), "455 ml");
  assert.equal(formatExactVolume(2500), "2.5 L");
  assert.equal(formatExactVolume(2455), "2,455 ml (2.45 L)");
});

test("reads a typed amount in ml or litres", () => {
  assert.equal(parseVolume("500", "ml"), 500);
  assert.equal(parseVolume("1.4", "l"), 1400);
  assert.equal(parseVolume("1.005", "l"), 1005);
  assert.equal(parseVolume(".5", "l"), 500);
  assert.equal(parseVolume("0", "ml"), 0);
});

test("refuses an empty, negative, part-ml or unclear amount", () => {
  for (const text of ["", "  ", ".", "abc", "-1", "0.5", "1,455", "1e3", "0x10"]) {
    assert.equal(parseVolume(text, "ml"), null, text);
  }
  assert.equal(parseVolume("1.0005", "l"), null);
});
