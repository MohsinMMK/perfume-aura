import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { Client, type QueryResult } from "pg";
import { buildCatalogSeedSql, parseCatalogSeed, type CatalogSeedProduct } from "./ops-catalog-seed";
import { requireDisposableTestDatabaseUrl } from "./test-database-guard";

const databaseUrl = requireDisposableTestDatabaseUrl();
const catalogRoot = resolve(import.meta.dirname, "../../../data/catalog");
const launch = parseCatalogSeed(
  readFileSync(resolve(catalogRoot, "launch-products.csv"), "utf8"),
  readFileSync(resolve(catalogRoot, "launch-variants.csv"), "utf8"),
);
const launchIds = launch.map((product) => product.id);

function fixture(overrides: Partial<CatalogSeedProduct> = {}): CatalogSeedProduct {
  const id = randomUUID();
  return {
    id,
    name: `Seed ${id}`,
    slug: `seed-${id}`,
    brand: null,
    series_slug: "inspired",
    price_reference: "SEED-TEST",
    sizes: [{ id: randomUUID(), sku: `SEED-${id}`, size_ml: 30, price: 48000 }],
    ...overrides,
  };
}

describe("Ops catalog seed SQL", () => {
  const client = new Client({ connectionString: databaseUrl });
  const createdIds: string[] = [];

  async function seed(products: readonly CatalogSeedProduct[]): Promise<Record<string, number>> {
    createdIds.push(...products.map((product) => product.id));
    try {
      const results = await client.query(buildCatalogSeedSql(products)) as unknown as QueryResult<Record<string, number>>[];
      const summary = results.find((result) => result.fields.some((field) => field.name === "products_added"));
      assert.ok(summary?.rows[0]);
      assert.equal(summary.rows.length, 1);
      return summary.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }

  async function auditCount(): Promise<number> {
    const result = await client.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM ops_audit_events WHERE action='catalog.seed_applied'",
    );
    return result.rows[0]?.count ?? 0;
  }

  async function snapshot(ids: readonly string[]): Promise<unknown> {
    const result = await client.query(`
      SELECT to_jsonb(p) AS product, to_jsonb(v) AS variant, to_jsonb(price) AS price
      FROM products p
      LEFT JOIN product_variants v ON v.product_id=p.id
      LEFT JOIN variant_prices price ON price.variant_id=v.id
      WHERE p.id = ANY($1::uuid[])
      ORDER BY p.id, v.id`, [ids]);
    return result.rows;
  }

  before(async () => {
    await client.connect();
    await client.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [launchIds]);
  });

  after(async () => {
    await client.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [createdIds]);
    await client.end();
  });

  it("loads the launch files once and never touches Ops changes again", async () => {
    const audits = await auditCount();
    assert.deepEqual(await seed(launch), { products_added: 114, products_skipped: 0, sizes_added: 322 });
    assert.equal(await auditCount(), audits + 1);

    const products = await client.query(`
      SELECT p.id, p.name, p.slug, p.brand, p.status, s.slug AS series_slug
      FROM products p JOIN product_series s ON s.id=p.series_id
      WHERE p.id = ANY($1::uuid[]) ORDER BY p.id`, [launchIds]);
    assert.deepEqual(products.rows, launch.map((product) => ({
      id: product.id, name: product.name, slug: product.slug, brand: product.brand,
      status: "active", series_slug: product.series_slug,
    })).sort((left, right) => left.id < right.id ? -1 : 1));

    const sizes = await client.query(`
      SELECT v.id, v.product_id, v.sku, v.size_ml, v.cost_cents, v.retail_cents, v.quantity_on_hand,
             v.reorder_level, v.status, price.currency, price.amount_minor, price.active,
             price.approved_at IS NOT NULL AS approved, price.approval_reference
      FROM product_variants v JOIN variant_prices price ON price.variant_id=v.id
      WHERE v.product_id = ANY($1::uuid[]) ORDER BY v.id`, [launchIds]);
    assert.deepEqual(sizes.rows, launch.flatMap((product) => product.sizes.map((size) => ({
      id: size.id, product_id: product.id, sku: size.sku, size_ml: size.size_ml, cost_cents: 0,
      retail_cents: size.price, quantity_on_hand: 0, reorder_level: 0, status: "active",
      currency: "INR", amount_minor: size.price, active: true, approved: true,
      approval_reference: product.series_slug === "signature" ? "COM-ADR-032" : "COM-ADR-036",
    }))).sort((left, right) => left.id < right.id ? -1 : 1));

    // Same joins as the storefront: without a publication nothing can be sold.
    const sellable = await client.query(`
      SELECT v.id FROM product_variants v
      JOIN products p ON p.id=v.product_id
      JOIN product_publications publication ON publication.product_id=p.id
      JOIN variant_prices price ON price.variant_id=v.id
      WHERE p.id = ANY($1::uuid[])`, [launchIds]);
    assert.equal(sellable.rowCount, 0);
    const related = await client.query(`
      SELECT (SELECT count(*) FROM product_media WHERE product_id = ANY($1::uuid[]))
           + (SELECT count(*) FROM commerce_collection_products WHERE product_id = ANY($1::uuid[]))
           + (SELECT count(*) FROM stock_movements m JOIN product_variants v ON v.id=m.variant_id
              WHERE v.product_id = ANY($1::uuid[])) AS total`, [launchIds]);
    assert.equal(Number(related.rows[0]?.total), 0);

    const [first, second] = launch;
    assert.ok(first?.sizes[0] && first.sizes[1] && first.sizes[2] && second);
    await client.query("UPDATE product_variants SET retail_cents=50000, version=version+1 WHERE id=$1", [first.sizes[0].id]);
    await client.query("UPDATE variant_prices SET amount_minor=50000 WHERE variant_id=$1", [first.sizes[0].id]);
    await client.query("UPDATE product_variants SET status='archived' WHERE id=$1", [first.sizes[1].id]);
    await client.query("DELETE FROM product_variants WHERE id=$1", [first.sizes[2].id]);
    await client.query("UPDATE products SET status='archived', name='Renamed in Ops', slug=$2 WHERE id=$1", [second.id, `renamed-${second.id}`]);
    const before = await snapshot(launchIds);

    assert.deepEqual(await seed(launch), { products_added: 0, products_skipped: 114, sizes_added: 0 });
    assert.deepEqual(await snapshot(launchIds), before);
    assert.equal(await auditCount(), audits + 1);
  });

  it("adds only the missing products beside existing ones", async () => {
    const existing = fixture();
    const missing = fixture();
    await seed([existing]);
    const before = await snapshot([existing.id]);
    assert.deepEqual(await seed([existing, missing]), { products_added: 1, products_skipped: 1, sizes_added: 1 });
    assert.deepEqual(await snapshot([existing.id]), before);
  });

  it("rolls everything back on a slug, SKU or size ID clash", async () => {
    const taken = fixture();
    const [takenSize] = taken.sizes;
    assert.ok(takenSize);
    await seed([taken]);
    const audits = await auditCount();
    const before = await snapshot([taken.id]);
    const clashes: readonly (readonly [Partial<CatalogSeedProduct>, RegExp])[] = [
      [{ slug: taken.slug }, /slug belongs to a different product/],
      [{ sizes: [{ ...takenSize, id: randomUUID() }] }, /SKU or size ID belongs to a different product/],
      [{ sizes: [{ ...takenSize, sku: `SEED-${randomUUID()}` }] }, /SKU or size ID belongs to a different product/],
    ];
    for (const [overrides, expected] of clashes) {
      const good = fixture();
      const bad = fixture(overrides);
      await assert.rejects(seed([good, bad]), expected);
      assert.deepEqual(await snapshot([good.id, bad.id]), []);
    }
    assert.deepEqual(await snapshot([taken.id]), before);
    assert.equal(await auditCount(), audits);
  });

  it("refuses a missing or archived series", async () => {
    const missing = fixture({ series_slug: `missing-${randomUUID()}` });
    await assert.rejects(seed([missing]), /series missing or not active/);

    const slug = `archived-${randomUUID()}`;
    await client.query("INSERT INTO product_series (name, slug, status) VALUES ('Archived', $1, 'archived')", [slug]);
    try {
      const archived = fixture({ series_slug: slug });
      await assert.rejects(seed([archived]), /series missing or not active/);
      assert.deepEqual(await snapshot([missing.id, archived.id]), []);
    } finally {
      await client.query("DELETE FROM product_series WHERE slug=$1", [slug]);
    }
  });

  it("stores awkward names exactly, whatever the server's string setting", async () => {
    const name = `L'Eau "d'Été" $seed$ $1 \\' \\n :name %s 香 🌹'; DROP TABLE products; --`;
    for (const setting of ["on", "off"]) {
      const product = fixture({ name, brand: "Viktor&Rolf's \\ $$" });
      await client.query(`SET standard_conforming_strings = ${setting}`);
      try {
        await seed([product]);
      } finally {
        await client.query("RESET standard_conforming_strings");
      }
      const saved = await client.query("SELECT name, brand FROM products WHERE id=$1", [product.id]);
      assert.deepEqual(saved.rows, [{ name, brand: product.brand }]);
    }
  });
});
