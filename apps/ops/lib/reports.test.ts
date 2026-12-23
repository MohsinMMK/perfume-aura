import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parseReportPeriod } from "./report-period";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFile(resolve(currentDirectory, path), "utf8");

test("top perfumes are counted from the bottles that left stock, one row per size", async () => {
  const report = await source("report-reads.ts");

  assert.match(
    report,
    /productName: products\.name,[\s\S]*?sizeMl: productVariants\.sizeMl,[\s\S]*?\.from\(stockMovements\)[\s\S]*?eq\(stockMovements\.type, "sale"\)[\s\S]*?\.groupBy\(productVariants\.id/,
  );
  assert.match(report, /sum\(-\$\{stockMovements\.quantityDelta\}\)/);
  assert.doesNotMatch(report, /invoiceLines/);
});

test("reads that skip the access check are reached only through the checked files", async () => {
  for (const [checked, unchecked] of [["reports.ts", "report-reads.ts"], ["home.ts", "home-reads.ts"]] as const) {
    assert.match(await source(checked), /await requireCapability\("finance\.view"\)/);
    assert.doesNotMatch(await source(unchecked), /^"use server"/);
  }
  for (const page of ["reports", "finance", "dashboard"]) {
    assert.doesNotMatch(
      await source(`../app/(dashboard)/${page}/page.tsx`),
      /(report|home)-reads|getSalesByChannel|getFinanceSnapshot/,
    );
  }
});

test("Reports and Profit accept only the periods they offer", () => {
  assert.equal(parseReportPeriod("1"), 1);
  assert.equal(parseReportPeriod("7"), 7);
  assert.equal(parseReportPeriod("90"), 90);
  for (const value of [undefined, "", "0", "365", "7.0", "abc"]) {
    assert.equal(parseReportPeriod(value), 30);
  }
});
