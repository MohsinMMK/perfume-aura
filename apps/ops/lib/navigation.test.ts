import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  navSectionsForRole,
  searchOnlyPagesForRole,
} from "../components/navigation/nav-sections";
import type { OpsRole } from "./ops-access";

const dashboard = resolve(dirname(fileURLToPath(import.meta.url)), "../app/(dashboard)");

const pagesFor = (role: OpsRole) => [
  ...navSectionsForRole(role).flatMap((section) => section.items),
  ...searchOnlyPagesForRole(role),
];

function find(role: OpsRole, words: string) {
  return pagesFor(role)
    .filter((page) =>
      [page.label, ...page.keywords].some((word) => word.toLowerCase().includes(words)),
    )
    .map((page) => page.href);
}

describe("page search", () => {
  it("lets the owner reach every page that needs no record id", async () => {
    const files = await readdir(dashboard, { recursive: true });
    const routes = files
      .filter((file) => file.endsWith("page.tsx") && !file.includes("["))
      .map((file) => `/${dirname(file)}`);
    assert.ok(routes.length > 20);
    const reachable = new Set(pagesFor("owner").map((page) => page.href));
    assert.deepEqual(routes.filter((route) => !reachable.has(route)), []);
  });

  it("still answers to the words the menu used before", () => {
    for (const [words, href] of [
      ["dashboard", "/dashboard"],
      ["product", "/products"],
      ["storefront", "/commerce"],
      ["accounts receivable", "/invoices/ar"],
      ["supplies", "/stock/supplies"],
      ["low stock", "/stock/low"],
      ["finance", "/finance"],
    ] as const) {
      assert.ok(find("owner", words).includes(href), words);
    }
  });

  it("hides owner pages from staff", () => {
    const staff = new Set(pagesFor("staff").map((page) => page.href));
    for (const href of ["/invoices/ar", "/payments", "/finance", "/reports", "/settings/staff", "/commerce/promotions"]) {
      assert.equal(staff.has(href), false, href);
    }
    for (const href of ["/sales/new", "/invoices", "/customers", "/settings/security"]) {
      assert.equal(staff.has(href), true, href);
    }
  });
});
