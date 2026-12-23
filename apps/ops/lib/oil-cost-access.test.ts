import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { hasOpsCapability } from "./ops-access";

const currentDirectory = dirname(fileURLToPath(import.meta.url));

const source = (path: string) => readFile(resolve(currentDirectory, path), "utf8");
const oilPage = "../app/(dashboard)/stock/oil";

test("oil purchase costs stay behind the owner-only cost capability", async () => {
  const [oil, reads, page, purchases, form] = await Promise.all([
    source("oil.ts"),
    source("oil-reads.ts"),
    source(`${oilPage}/page.tsx`),
    source(`${oilPage}/oil-purchases.tsx`),
    source("../components/stock/receive-oil-form.tsx"),
  ]);

  // The reads module trusts its caller, so it must never become an endpoint.
  assert.doesNotMatch(reads, /^"use server"/m);
  assert.match(
    oil,
    /readOilPurchases\(\{[^}]*canViewCost: hasOpsCapability\(session\.user\.role, "stock\.view-cost"\)/s,
  );
  assert.match(
    reads,
    /totalCostCents:\s*canViewCost\s*\?\s*oilLots\.totalCostCents\s*:\s*sql<number \| null>`null::int`/s,
  );
  assert.equal(reads.match(/oilLots\.totalCostCents/g)?.length, 1);
  assert.match(
    oil,
    /data\.totalCost !== undefined && !canViewCost[\s\S]*Only an owner can record purchase costs/s,
  );
  assert.match(page, /canViewCost = hasOpsCapability\(session\.user\.role, "stock\.view-cost"\)/);
  assert.match(purchases, /canViewCost \? \(\s*<TableHeaderCell[^>]*>Cost<\/TableHeaderCell>/s);
  assert.match(form, /canViewCost \? \(\s*<FormField[\s\S]*name="totalCost"/s);
});

test("staff can add oil but not correct it", async () => {
  assert.equal(hasOpsCapability("staff", "stock.receive"), true);
  assert.equal(hasOpsCapability("staff", "stock.adjust"), false);
  assert.equal(hasOpsCapability("owner", "stock.adjust"), true);

  const oil = await source("oil.ts");
  const action = oil.slice(oil.indexOf("export async function correctOilAction"));
  const authorize = action.indexOf('requireCapability("stock.adjust")');
  assert.ok(authorize > 0);
  assert.ok(authorize < action.indexOf("correctOilSchema.safeParse"));
  assert.ok(authorize < action.indexOf("await correctOil("));
});

test("every oil read and action checks a capability before anything else", async () => {
  const oil = await source("oil.ts");
  const functions = oil.split("export async function ").slice(1);
  assert.equal(functions.length, 7);
  for (const body of functions) {
    const name = body.slice(0, body.indexOf("("));
    const check = body.indexOf("await requireCapability(");
    const work = body.search(/readOil|safeParse|receiveOilLot\(|correctOil\(/);
    assert.ok(check > 0 && check < work, name);
  }
});
