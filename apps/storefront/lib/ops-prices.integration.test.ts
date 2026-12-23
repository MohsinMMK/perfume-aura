/**
 * The website listing read from Ops prices, through the real storefront role
 * and its reviewed grant script, on a guarded disposable database.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pool } from "@perfume-aura/db";
import { catalogProductId, listingVariantId } from "@perfume-aura/db/catalog-identity";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import React, { createElement, type ContextType, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET, POST } from "../app/api/cart/route";
import CollectionPage from "../app/collections/[slug]/page";
import ProductPage from "../app/products/[slug]/page";
import SearchPage from "../app/search/page";
import ShopPage from "../app/shop/page";
import { CartProvider } from "../components/cart-provider";
import {
  findStorefrontVariant,
  getFeaturedProducts,
  getStorefrontCollection,
  getStorefrontProducts,
} from "./catalog";
import { listingWorkbookProducts } from "./listing-workbook-data";
import { formatMoney } from "./money";

// The shared UI package compiles to React.createElement under tsx.
Object.assign(globalThis, { React });

const databaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);

const role = `ops_prices_${randomBytes(8).toString("hex")}`;
const password = randomBytes(16).toString("hex");
const roleUrl = new URL(databaseUrl);
roleUrl.username = role;
roleUrl.password = password;
let rolePool: Pool;

const productIds = listingWorkbookProducts.map((product) => catalogProductId(product.sourceKey));
// Not a price in the file, and different for every size.
const sizes = listingWorkbookProducts.flatMap((product) =>
  product.variants.map((variant) => ({
    listingId: variant.id,
    id: listingVariantId(product.sourceKey, variant.sizeMl),
    productId: catalogProductId(product.sourceKey),
    sizeMl: variant.sizeMl,
  })),
).map((size, index) => ({ ...size, amountMinor: 10_100 + index * 100 }));

const environmentNames = ["DATABASE_URL", "STOREFRONT_OPS_PRICES", "STOREFRONT_PREVIEW_CATALOG", "STOREFRONT_PUBLIC_RELEASE"] as const;
const savedEnvironment = environmentNames.map((name) => [name, process.env[name]] as const);

const removeSeed = () => pool.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [productIds]);
const seeded = (listingId: string) => {
  const size = sizes.find((candidate) => candidate.listingId === listingId);
  assert.ok(size);
  return size;
};
async function listedPrice(listingId: string): Promise<number | null> {
  const found = await findStorefrontVariant(listingId);
  assert.ok(found);
  assert.equal(found.variant.purchasable, found.variant.price !== null);
  return found.variant.price?.amountMinor ?? null;
}

before(async () => {
  await removeSeed();
  await pool.query(
    "INSERT INTO products (id, name, slug, status) SELECT id, 'Ops price test', 'ops-price-test-' || id, 'active' FROM unnest($1::uuid[]) AS id",
    [productIds],
  );
  // retail_cents differs on purpose: the website must not depend on it.
  await pool.query(
    `INSERT INTO product_variants (id, product_id, sku, size_ml, cost_cents, retail_cents, status)
     SELECT id, product_id, 'OPS-PRICE-' || id, size_ml, 1, 7, 'active'
     FROM unnest($1::uuid[], $2::uuid[], $3::integer[]) AS seed(id, product_id, size_ml)`,
    [sizes.map((size) => size.id), sizes.map((size) => size.productId), sizes.map((size) => size.sizeMl)],
  );
  await pool.query(
    `INSERT INTO variant_prices (variant_id, currency, amount_minor, approved_at, approval_reference, active)
     SELECT id, 'INR', amount, now(), 'ops-price-test', true FROM unnest($1::uuid[], $2::integer[]) AS seed(id, amount)`,
    [sizes.map((size) => size.id), sizes.map((size) => size.amountMinor)],
  );
  await pool.query(`CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD '${password}'`);
  const grants = spawnSync("psql", [
    "-X", "-q", "-v", "ON_ERROR_STOP=1", "-v", `runtime_role=${role}`,
    "-f", fileURLToPath(new URL("../../../packages/db/sql/storefront-runtime-grants.sql", import.meta.url)),
    databaseUrl.toString(),
  ], { encoding: "utf8" });
  assert.equal(grants.status, 0, grants.stderr);
  rolePool = new Pool({ connectionString: roleUrl.toString(), max: 1 });

  // The price reader opens its own connection on first use, so from here on
  // the listing reads as the restricted role. `pool` stays the owner.
  process.env.DATABASE_URL = roleUrl.toString();
  process.env.STOREFRONT_OPS_PRICES = "true";
  process.env.STOREFRONT_PREVIEW_CATALOG = "true";
  delete process.env.STOREFRONT_PUBLIC_RELEASE;
});

after(async () => {
  for (const [name, value] of savedEnvironment) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await rolePool?.end();
  await removeSeed();
  await pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = $1", [role]);
  await pool.query(`DROP OWNED BY ${role}`);
  await pool.query(`DROP ROLE ${role}`);
  await pool.end();
});

it("reads as the restricted role, which still cannot read cost or shop price", async () => {
  await getStorefrontProducts();
  const { rows } = await pool.query(
    "SELECT 1 FROM pg_stat_activity WHERE usename = $1 AND application_name = 'perfume-aura-storefront-prices'",
    [role],
  );
  assert.ok(rows.length > 0, "the listing must use the restricted role");
  for (const column of ["cost_cents", "retail_cents"]) {
    await assert.rejects(rolePool.query(`SELECT ${column} FROM product_variants LIMIT 1`), { code: "42501" });
  }
  await assert.rejects(rolePool.query("UPDATE variant_prices SET amount_minor = 1"), { code: "42501" });
});

it("shows the exact Ops price of all 322 sizes on every listing path", async () => {
  const expected = new Map<string, number>(sizes.map((size) => [size.listingId, size.amountMinor]));
  assert.equal(expected.size, 322);
  const products = await getStorefrontProducts();
  const collections = await Promise.all(["signature", "inspired", "unknown"].map(getStorefrontCollection));
  const listed = collections.flatMap((collection) => collection?.products ?? []);
  assert.equal(listed.length, 114);
  const featured = await getFeaturedProducts();
  assert.deepEqual(featured.map((product) => product.slug), ["regent-noir", "inspired-by-bvlgari-tygar"]);
  assert.equal(products.flatMap((product) => product.variants).length, 322);
  for (const variant of [...products, ...listed, ...featured].flatMap((product) => product.variants)) {
    assert.deepEqual(variant.price, { currency: "INR", amountMinor: expected.get(variant.id) }, variant.id);
  }
});

it("shows a changed price on the next request", async () => {
  const size = seeded("main_list:1:30");
  assert.equal(await listedPrice(size.listingId), size.amountMinor);
  await pool.query("UPDATE variant_prices SET amount_minor = 98700 WHERE variant_id = $1", [size.id]);
  assert.equal(await listedPrice(size.listingId), 98_700);
  await pool.query("UPDATE variant_prices SET amount_minor = $2 WHERE variant_id = $1", [size.id, size.amountMinor]);
  assert.equal(await listedPrice(size.listingId), size.amountMinor);
});

it("shows no price for anything archived, inactive, unapproved, unpriced or resized", async () => {
  const size = seeded("main_list:2:30");
  const cases = [
    ["UPDATE products SET status = 'archived' WHERE id = $1", "UPDATE products SET status = 'active' WHERE id = $1", size.productId],
    ["UPDATE product_variants SET status = 'archived' WHERE id = $1", "UPDATE product_variants SET status = 'active' WHERE id = $1", size.id],
    ["UPDATE product_variants SET size_ml = 35 WHERE id = $1", "UPDATE product_variants SET size_ml = 30 WHERE id = $1", size.id],
    ["UPDATE variant_prices SET active = false WHERE variant_id = $1", "UPDATE variant_prices SET active = true WHERE variant_id = $1", size.id],
    ["UPDATE variant_prices SET approved_at = NULL WHERE variant_id = $1", "UPDATE variant_prices SET approved_at = now() WHERE variant_id = $1", size.id],
    ["UPDATE variant_prices SET approval_reference = NULL WHERE variant_id = $1", "UPDATE variant_prices SET approval_reference = 'ops-price-test' WHERE variant_id = $1", size.id],
    ["UPDATE variant_prices SET amount_minor = 0 WHERE variant_id = $1", `UPDATE variant_prices SET amount_minor = ${size.amountMinor} WHERE variant_id = $1`, size.id],
  ] as const;
  for (const [change, restore, id] of cases) {
    await pool.query(change, [id]);
    assert.equal(await listedPrice(size.listingId), null, change);
    await pool.query(restore, [id]);
    assert.equal(await listedPrice(size.listingId), size.amountMinor, restore);
  }
  assert.equal(await listedPrice("main_list:3:30"), seeded("main_list:3:30").amountMinor);
});

it("renders Ops prices, and pending ones, on the real pages", async () => {
  const noop = () => undefined;
  const router = { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop } as unknown as ContextType<typeof AppRouterContext>;
  const render = (page: ReactElement) => renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, createElement(CartProvider, null, page)),
  );
  const slug = "inspired-by-bvlgari-tygar";
  const price = (listingId: string) => formatMoney({ currency: "INR", amountMinor: seeded(listingId).amountMinor });
  const product = async () => render(await ProductPage({ params: Promise.resolve({ slug }) }));
  const grids = async () => [
    render(await ShopPage({ searchParams: Promise.resolve({ q: "tygar" }) })),
    render(await SearchPage({ searchParams: Promise.resolve({ q: "tygar" }) })),
    render(await CollectionPage({ params: Promise.resolve({ slug: "inspired" }) })),
  ];

  assert.ok((await product()).includes(`From ${price("main_list:1:30")}<`));
  for (const html of await grids()) assert.ok(html.includes(`>${price("main_list:1:30")}<`));

  // The smallest size loses its price: the next one leads, everywhere.
  await pool.query("UPDATE variant_prices SET active = false WHERE variant_id = $1", [seeded("main_list:1:30").id]);
  assert.ok((await product()).includes(`From ${price("main_list:1:50")}<`));
  for (const html of await grids()) {
    assert.equal(html.includes(`>${price("main_list:1:30")}<`), false);
    assert.ok(html.includes(`>${price("main_list:1:50")}<`));
  }

  // No size has a price: the pages still render.
  const productId = seeded("main_list:1:30").productId;
  await pool.query("UPDATE products SET status = 'archived' WHERE id = $1", [productId]);
  const html = await product();
  assert.match(html, /Price not available yet/u);
  assert.match(html, /Price pending/u);
  assert.match(html, /Price%20per%20bottle%3A%20Please%20confirm/u);
  for (const grid of await grids()) assert.match(grid, />Pending</u);

  await pool.query("UPDATE products SET status = 'active' WHERE id = $1", [productId]);
  await pool.query("UPDATE variant_prices SET active = true WHERE variant_id = $1", [seeded("main_list:1:30").id]);
});

it("uses the current Ops price in the cart and refuses a size without one", async () => {
  const size = seeded("main_list:4:30");
  const url = "http://localhost/api/cart";
  const post = (cookie = "", quantity = 2) => POST(new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost", "sec-fetch-site": "same-origin", cookie },
    body: JSON.stringify({ variantId: size.listingId, quantity }),
  }));
  const added = await post();
  assert.equal(added.status, 200, await added.clone().text());
  assert.equal((await added.json()).subtotal.amountMinor, size.amountMinor * 2);
  const cookie = added.headers.get("set-cookie")?.split(";")[0] ?? "";
  const read = async () => (await GET(new NextRequest(url, { headers: { cookie } }))).json();

  await pool.query("UPDATE variant_prices SET amount_minor = 12300 WHERE variant_id = $1", [size.id]);
  assert.equal((await read()).subtotal.amountMinor, 24_600);

  await pool.query("UPDATE variant_prices SET active = false WHERE variant_id = $1", [size.id]);
  assert.deepEqual((await read()).lines, []);
  const refused = await post(cookie);
  assert.equal(refused.status, 409);
  const refusal = await refused.json();
  assert.equal(refusal.error, "This item is not currently purchasable.");
  // The open tab drops the old line and subtotal at once.
  assert.deepEqual(refusal.cart.lines, []);

  // Removing the item works without a price, and it stays removed.
  assert.equal((await post(cookie, 0)).status, 200);
  await pool.query("UPDATE variant_prices SET active = true, amount_minor = $2 WHERE variant_id = $1", [size.id, size.amountMinor]);
  assert.deepEqual((await read()).lines, []);
});

// Last: a failed read starts a pause during which the reader does not ask again.
it("keeps the last prices when the database refuses the read", async () => {
  const size = seeded("main_list:5:30");
  assert.equal(await listedPrice(size.listingId), size.amountMinor);
  const logged: string[] = [];
  const logError = console.error;
  console.error = (...args: unknown[]) => { logged.push(JSON.stringify(args)); };
  try {
    await pool.query(`REVOKE SELECT ON variant_prices FROM ${role}`);
    assert.equal(await listedPrice(size.listingId), size.amountMinor);
    assert.equal(await listedPrice(size.listingId), size.amountMinor);
  } finally {
    console.error = logError;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /42501/u);
  assert.equal(logged[0].includes(role), false);
});
