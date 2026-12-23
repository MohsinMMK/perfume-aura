import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const currentDirectory = dirname(fileURLToPath(import.meta.url));

// revalidateStockPages() covers /reports; stock-idempotency-contract.test.ts
// pins its path list.
const refreshesReports = /revalidatePath\("\/reports"\)|revalidateStockPages\(\)/;

test("oil changes and completed sales refresh operations reports", async () => {
  const [oil, sales] = await Promise.all([
    readFile(resolve(currentDirectory, "oil.ts"), "utf8"),
    readFile(resolve(currentDirectory, "sales.ts"), "utf8"),
  ]);

  assert.match(oil, refreshesReports);
  assert.match(sales, refreshesReports);
});
