import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { hasOpsCapability, type OpsCapability } from "./ops-access";

const directory = dirname(fileURLToPath(import.meta.url));

/** The capabilities each read asks for, and whether staff hold all of them. */
const reads: readonly [file: string, name: string, needs: OpsCapability[], staff: boolean][] = [
  ["invoices.ts", "listInvoices", ["invoices.view"], true],
  ["invoices.ts", "getInvoice", ["invoices.view"], true],
  ["invoices.ts", "listUnpaidInvoices", ["finance.view"], false],
  ["invoices.ts", "getUnpaidTotals", ["finance.view"], false],
  ["payments.ts", "listPayments", ["payments.record"], false],
  ["payments.ts", "getCashCollectedCents", ["finance.view"], false],
  ["customers.ts", "listCustomers", ["customers.view"], true],
  ["customers.ts", "getCustomer", ["customers.view"], true],
  ["customers.ts", "listCustomersWithPhone", ["customers.view"], true],
  ["customers.ts", "getCustomerOverview", ["customers.view"], true],
  ["customers.ts", "listPossibleWebsiteOrders", ["customers.view", "commerce.view"], true],
  ["sales.ts", "listSaleCatalog", ["sales.complete"], true],
];

describe("sales, invoice, payment and customer reads", () => {
  for (const [file, name, needs, staff] of reads) {
    it(`${name} checks ${needs.join(" and ")} before it reads`, async () => {
      const source = await readFile(resolve(directory, file), "utf8");
      const start = source.indexOf(`async function ${name}(`);
      assert.notEqual(start, -1);
      const body = source.slice(start, source.indexOf("\n}\n", start));
      const checks = [...body.matchAll(/await requireCapability\("([^"]+)"\)/g)];
      assert.deepEqual(checks.map((check) => check[1]), needs);
      const firstRead = body.search(/\bdb\b|\bread[A-Z]\w*\(/);
      assert.ok(firstRead === -1 || firstRead > checks.at(-1)!.index);
      assert.equal(needs.every((need) => hasOpsCapability("staff", need)), staff);
      assert.ok(needs.every((need) => hasOpsCapability("owner", need)));
    });
  }

  it("asks the role, not the page, before showing customer totals", async () => {
    const source = await readFile(resolve(directory, "customers.ts"), "utf8");
    assert.equal(
      source.match(/canSeeMoney: hasOpsCapability\(session\.user\.role, "finance\.view"\)/g)?.length,
      2,
    );
  });
});
