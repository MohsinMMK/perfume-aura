import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { catalogProductId, listingVariantId } from "./catalog-identity";
import { buildCatalogSeedSql, parseCatalogSeed } from "./ops-catalog-seed";

const catalogRoot = resolve(import.meta.dirname, "../../../data/catalog");
const productsCsv = readFileSync(resolve(catalogRoot, "launch-products.csv"), "utf8");
const variantsCsv = readFileSync(resolve(catalogRoot, "launch-variants.csv"), "utf8");

function changed(input: string, from: string, to: string): string {
  assert.ok(input.includes(from), `fixture no longer contains ${from}`);
  return input.replace(from, to);
}

describe("Ops catalog seed input", () => {
  it("maps the launch files to 114 products and 322 sizes", () => {
    const products = parseCatalogSeed(productsCsv, variantsCsv);
    assert.equal(products.length, 114);
    assert.equal(products.flatMap((product) => product.sizes).length, 322);
    // Read the prices a second way, so a parser mistake cannot hide itself.
    assert.deepEqual(
      new Map(products.flatMap((product) => product.sizes.map((size) => [size.id, size.price] as const))),
      new Map(variantsCsv.trimEnd().split("\n").slice(1).map((line) => {
        const [key, sizeMl, , , , , price] = line.split(",");
        return [listingVariantId(key ?? "", Number(sizeMl)), Number(price)] as const;
      })),
    );

    const main = products.find((product) => product.id === catalogProductId("main_list:1"));
    assert.equal(main?.series_slug, "inspired");
    assert.equal(main?.price_reference, "COM-ADR-036");
    assert.equal(main?.brand, "Bvlgari");
    assert.deepEqual(main?.sizes[0], {
      id: listingVariantId("main_list:1", 30), sku: "PA-M001-30", size_ml: 30, price: 70000,
    });
    const signature = products.find((product) => product.id === catalogProductId("signature_series:1"));
    assert.equal(signature?.series_slug, "signature");
    assert.equal(signature?.price_reference, "COM-ADR-032");
    assert.equal(signature?.brand, null);
    assert.deepEqual(signature?.sizes.map((size) => size.sku), ["PA-S001-50", "PA-S001-105"]);
  });

  it("refuses files that are not exactly the expected catalog", () => {
    const firstSize = "main_list:1,30,bottle,INR,,,70000";
    const secondProduct = "main_list:2,main_list,2,Dior Sauvage,Inspired by Dior Sauvage,inspired-by-dior-sauvage";
    const cases: readonly (readonly [string, string, RegExp])[] = [
      [productsCsv, changed(variantsCsv, firstSize, "main_list:1,30,bottle,INR,,,0"), /positive whole number/],
      [productsCsv, changed(variantsCsv, firstSize, "main_list:1,30,bottle,INR,,,700.5"), /positive whole number/],
      [productsCsv, changed(variantsCsv, firstSize, "main_list:1,30,bottle,INR,,,3000000000"), /too large/],
      [productsCsv, changed(variantsCsv, firstSize, "main_list:1,30,bottle,USD,,,70000"), /currency must be INR/],
      [productsCsv, changed(variantsCsv, firstSize, "main_list:1,35,bottle,INR,,,70000"), /sizes must be 30, 50, 100/],
      [productsCsv, changed(variantsCsv, firstSize, "main_list:1,50,bottle,INR,,,70000"), /duplicate size/],
      [productsCsv, changed(variantsCsv, firstSize, "main_list:999,30,bottle,INR,,,70000"), /sizes must be 30, 50, 100/],
      [changed(productsCsv, secondProduct, secondProduct.replace(/inspired-by-dior-sauvage$/, "inspired-by-bvlgari-tygar")), variantsCsv, /duplicate public_name_slug/],
      [changed(productsCsv, secondProduct, secondProduct.replace("main_list:2,main_list,2", "main_list:1,main_list,1")), variantsCsv, /duplicate source_key/],
      [changed(productsCsv, "inspired_collection", "other_collection"), variantsCsv, /unknown collection/],
      [changed(productsCsv, "source_key", "key"), variantsCsv, /headers changed/],
      [`${productsCsv.trimEnd().split("\n").slice(0, -1).join("\n")}\n`, variantsCsv, /unknown source_key/],
      [
        `${productsCsv.trimEnd().split("\n").slice(0, -1).join("\n")}\n`,
        `${variantsCsv.trimEnd().split("\n").slice(0, -2).join("\n")}\n`,
        /expected 114 products/,
      ],
    ];
    for (const [products, variants, expected] of cases) {
      assert.throws(() => parseCatalogSeed(products, variants), expected);
    }
  });

  it("prints exactly the built SQL, and only when run directly", () => {
    const packageRoot = resolve(import.meta.dirname, "..");
    const sql = execFileSync("pnpm", ["exec", "tsx", "src/ops-catalog-seed.ts"], {
      cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    });
    assert.equal(
      createHash("sha256").update(sql).digest("hex"),
      createHash("sha256").update(buildCatalogSeedSql(parseCatalogSeed(productsCsv, variantsCsv))).digest("hex"),
    );
    assert.match(sql, /^BEGIN;\n/);
    assert.match(sql, /\nCOMMIT;\n$/);
    assert.doesNotMatch(sql, /[^\n\x20-\x7e]/);
    assert.doesNotMatch(sql, /\b(?:UPDATE|DELETE|ON CONFLICT)\b/);
    const imported = execFileSync(
      "pnpm",
      ["exec", "tsx", "--input-type=module", "-e", 'await import("./src/ops-catalog-seed.ts")'],
      { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    assert.equal(imported, "");
  });
});
