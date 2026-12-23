import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsvRows } from "./catalog-csv";
import { catalogProductId, listingVariantId } from "./catalog-identity";

/**
 * Prints the SQL that loads the launch perfumes into Ops. It never connects to
 * a database: the operator reviews the SQL and pipes it to psql as the owner.
 */

const productHeaders = ["source_key", "source_section", "source_number", "source_name", "public_name", "public_name_slug", "name_approval_status", "collection", "identity_type", "source_name_review_status", "reference_brand", "reference_fragrance", "reference_mapping_status", "reference_display_status", "legal_review_status", "audience", "fragrance_family", "top_notes", "heart_notes", "base_notes", "occasion", "season", "intensity", "concentration", "longevity_guidance", "sillage", "ingredients", "usage_instructions", "image_status", "launch_scope", "approval_status", "review_notes"] as const;
const variantHeaders = ["source_key", "size_ml", "variant_type", "currency", "sku", "barcode", "retail_price_minor", "cost_minor", "opening_stock", "reorder_level", "availability_intent", "stock_status", "launch_scope", "approval_status", "review_notes"] as const;

const expectedProducts = 114;
const expectedSizes = 322;
const maximumPriceMinor = 2_147_483_647;

const sections = {
  main_list: {
    collections: ["inspired_collection", "unknown_collection"],
    seriesSlug: "inspired",
    skuLetter: "M",
    sizes: [30, 50, 100],
    priceApprovalReference: "COM-ADR-036",
  },
  signature_series: {
    collections: ["signature_series"],
    seriesSlug: "signature",
    skuLetter: "S",
    sizes: [50, 105],
    priceApprovalReference: "COM-ADR-032",
  },
} as const;

export type CatalogSeedSize = Readonly<{ id: string; sku: string; size_ml: number; price: number }>;

export type CatalogSeedProduct = Readonly<{
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  series_slug: string;
  price_reference: string;
  sizes: readonly CatalogSeedSize[];
}>;

function isSection(value: string | undefined): value is keyof typeof sections {
  return value !== undefined && Object.hasOwn(sections, value);
}

/** Reads the two launch files strictly; any surprise stops before SQL exists. */
export function parseCatalogSeed(productsCsv: string, variantsCsv: string): CatalogSeedProduct[] {
  const productRows = parseCsvRows(productsCsv, productHeaders, "launch-products.csv");
  const variantRows = parseCsvRows(variantsCsv, variantHeaders, "launch-variants.csv");

  const prices = new Map<string, Map<number, number>>();
  for (const row of variantRows) {
    const key = row.source_key ?? "";
    const label = `${key} ${row.size_ml} ml`;
    assert.match(row.size_ml ?? "", /^[1-9]\d*$/, `${label}: size must be a whole number`);
    assert.match(row.retail_price_minor ?? "", /^[1-9]\d*$/, `${label}: price must be a positive whole number of paise`);
    assert.equal(row.currency, "INR", `${label}: currency must be INR`);
    const price = Number(row.retail_price_minor);
    assert.ok(price <= maximumPriceMinor, `${label}: price is too large`);
    const productPrices = prices.get(key) ?? new Map<number, number>();
    const sizeMl = Number(row.size_ml);
    assert.ok(!productPrices.has(sizeMl), `${label}: duplicate size`);
    productPrices.set(sizeMl, price);
    prices.set(key, productPrices);
  }

  const keys = new Set<string>();
  const slugs = new Set<string>();
  const skus = new Set<string>();
  const products = productRows.map((row): CatalogSeedProduct => {
    const key = row.source_key ?? "";
    assert.ok(!keys.has(key), `duplicate source_key ${key}`);
    keys.add(key);
    const sectionName = row.source_section;
    assert.ok(isSection(sectionName), `${key}: unknown source_section ${sectionName}`);
    const section = sections[sectionName];
    assert.match(row.source_number ?? "", /^[1-9]\d*$/, `${key}: source_number must be a whole number`);
    assert.equal(key, `${sectionName}:${row.source_number}`, `${key}: source_key does not match its section and number`);
    assert.ok(
      (section.collections as readonly string[]).includes(row.collection ?? ""),
      `${key}: unknown collection ${row.collection}`,
    );
    const name = row.public_name ?? "";
    assert.ok(name !== "" && name === name.trim(), `${key}: public_name must be present without outer spaces`);
    const slug = row.public_name_slug ?? "";
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${key}: invalid public_name_slug`);
    assert.ok(!slugs.has(slug), `duplicate public_name_slug ${slug}`);
    slugs.add(slug);

    const productPrices = prices.get(key) ?? new Map<number, number>();
    assert.deepEqual(
      [...productPrices.keys()].sort((left, right) => left - right),
      [...section.sizes],
      `${key}: sizes must be ${section.sizes.join(", ")} ml`,
    );
    const number = String(row.source_number).padStart(3, "0");
    return {
      id: catalogProductId(key),
      name,
      slug,
      brand: row.reference_brand?.trim() || null,
      series_slug: section.seriesSlug,
      price_reference: section.priceApprovalReference,
      sizes: [...productPrices].map(([sizeMl, price]) => {
        const sku = `PA-${section.skuLetter}${number}-${sizeMl}`;
        assert.ok(!skus.has(sku), `duplicate SKU ${sku}`);
        skus.add(sku);
        return { id: listingVariantId(key, sizeMl), sku, size_ml: sizeMl, price };
      }),
    };
  });
  for (const key of prices.keys()) assert.ok(keys.has(key), `sizes reference an unknown source_key ${key}`);
  assert.equal(products.length, expectedProducts, `expected ${expectedProducts} products`);
  assert.equal(skus.size, expectedSizes, `expected ${expectedSizes} sizes`);
  return products;
}

/**
 * An escape string keeps its meaning under every server setting, and pure ASCII
 * keeps names intact whatever encoding the psql client assumes.
 */
function jsonLiteral(value: unknown): string {
  const json = JSON.stringify(value).replace(
    /[^\x20-\x7e]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return `E'${json.replaceAll("\\", "\\\\").replaceAll("'", "''")}'::jsonb`;
}

/**
 * One insert-only transaction. A product whose ID already exists is skipped
 * whole, so running this again can never undo a price or an archive made in Ops.
 */
export function buildCatalogSeedSql(products: readonly CatalogSeedProduct[]): string {
  return `BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL client_min_messages = warning;

DO $seed$ BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('perfume-aura-catalog-import'));
END $seed$;

CREATE TEMP TABLE catalog_seed_products ON COMMIT DROP AS
SELECT seed.*, NOT EXISTS (SELECT 1 FROM public.products AS p WHERE p.id = seed.id) AS is_new
FROM jsonb_to_recordset(${jsonLiteral(products)})
  AS seed(id uuid, name text, slug text, brand text, series_slug text, price_reference text, sizes jsonb);

CREATE TEMP TABLE catalog_seed_sizes ON COMMIT DROP AS
SELECT size.*, seed.id AS product_id, seed.price_reference
FROM catalog_seed_products AS seed
CROSS JOIN LATERAL jsonb_to_recordset(seed.sizes) AS size(id uuid, sku text, size_ml integer, price integer)
WHERE seed.is_new;

DO $seed$
DECLARE
  clash text;
BEGIN
  -- Holds each series as it is until the new products point at it.
  PERFORM 1 FROM public.product_series
  WHERE slug IN (SELECT series_slug FROM catalog_seed_products WHERE is_new)
  FOR SHARE;
  SELECT string_agg(DISTINCT seed.series_slug, ', ') INTO clash
  FROM catalog_seed_products AS seed
  WHERE seed.is_new AND NOT EXISTS (
    SELECT 1 FROM public.product_series AS s WHERE s.slug = seed.series_slug AND s.status = 'active'
  );
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'catalog seed: series missing or not active: %', clash;
  END IF;

  SELECT string_agg(seed.slug, ', ') INTO clash
  FROM catalog_seed_products AS seed
  JOIN public.products AS p ON p.slug = seed.slug
  WHERE seed.is_new;
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'catalog seed: slug belongs to a different product: %', clash;
  END IF;

  SELECT string_agg(DISTINCT size.sku, ', ') INTO clash
  FROM catalog_seed_sizes AS size
  JOIN public.product_variants AS v ON v.id = size.id OR v.sku = size.sku;
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'catalog seed: SKU or size ID belongs to a different product: %', clash;
  END IF;
END $seed$;

INSERT INTO public.products (id, name, slug, brand, status, series_id)
SELECT seed.id, seed.name, seed.slug, seed.brand, 'active', s.id
FROM catalog_seed_products AS seed
JOIN public.product_series AS s ON s.slug = seed.series_slug
WHERE seed.is_new;

INSERT INTO public.product_variants
  (id, product_id, sku, size_ml, cost_cents, retail_cents, quantity_on_hand, reorder_level, status)
SELECT id, product_id, sku, size_ml, 0, price, 0, 0, 'active' FROM catalog_seed_sizes;

INSERT INTO public.variant_prices
  (variant_id, currency, amount_minor, approved_at, approval_reference, active)
SELECT id, 'INR', price, now(), price_reference, true FROM catalog_seed_sizes;

DO $seed$
DECLARE
  expected_products integer := (SELECT count(*) FROM catalog_seed_products WHERE is_new);
  expected_sizes integer := (SELECT count(*) FROM catalog_seed_sizes);
  saved_products integer;
  saved_sizes integer;
  matching_sizes integer;
BEGIN
  SELECT count(*) INTO saved_products
  FROM catalog_seed_products AS seed
  JOIN public.products AS p ON p.id = seed.id AND p.name = seed.name AND p.slug = seed.slug
    AND p.brand IS NOT DISTINCT FROM seed.brand AND p.status = 'active'
  JOIN public.product_series AS s ON s.id = p.series_id AND s.slug = seed.series_slug
  WHERE seed.is_new;
  SELECT count(*) INTO saved_sizes
  FROM public.product_variants AS v
  JOIN catalog_seed_products AS seed ON seed.id = v.product_id AND seed.is_new;
  SELECT count(*) INTO matching_sizes
  FROM catalog_seed_sizes AS size
  JOIN public.product_variants AS v ON v.id = size.id AND v.product_id = size.product_id
    AND v.sku = size.sku AND v.size_ml = size.size_ml AND v.retail_cents = size.price
  JOIN public.variant_prices AS price ON price.variant_id = v.id AND price.currency = 'INR'
    AND price.amount_minor = size.price AND price.approved_at IS NOT NULL
    AND price.approval_reference = size.price_reference AND price.active;
  IF saved_products <> expected_products OR saved_sizes <> expected_sizes OR matching_sizes <> expected_sizes THEN
    RAISE EXCEPTION 'catalog seed: saved rows do not match (products % of %, sizes %, matching prices % of %)',
      saved_products, expected_products, saved_sizes, matching_sizes, expected_sizes;
  END IF;
END $seed$;

INSERT INTO public.ops_audit_events (id, actor_user_id, action, target_type, metadata)
SELECT gen_random_uuid()::text, NULL, 'catalog.seed_applied', 'catalog_seed', jsonb_build_object(
  'products_added', count(*) FILTER (WHERE is_new),
  'products_skipped', count(*) FILTER (WHERE NOT is_new),
  'sizes_added', (SELECT count(*) FROM catalog_seed_sizes)
)
FROM catalog_seed_products
HAVING count(*) FILTER (WHERE is_new) > 0;

SELECT
  count(*) FILTER (WHERE is_new)::integer AS products_added,
  count(*) FILTER (WHERE NOT is_new)::integer AS products_skipped,
  (SELECT count(*) FROM catalog_seed_sizes)::integer AS sizes_added
FROM catalog_seed_products;

COMMIT;
`;
}

async function printCatalogSeed(): Promise<void> {
  const catalogRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../data/catalog");
  const [productsCsv, variantsCsv] = await Promise.all([
    readFile(resolve(catalogRoot, "launch-products.csv"), "utf8"),
    readFile(resolve(catalogRoot, "launch-variants.csv"), "utf8"),
  ]);
  const products = parseCatalogSeed(productsCsv, variantsCsv);
  const sql = buildCatalogSeedSql(products);
  const sizes = products.reduce((total, product) => total + product.sizes.length, 0);
  process.stdout.write(sql);
  process.stderr.write(`Catalog seed SQL: ${products.length} products, ${sizes} sizes\nSHA-256: ${createHash("sha256").update(sql).digest("hex")}\n`);
}

if (process.argv[1]?.endsWith("/ops-catalog-seed.ts")) await printCatalogSeed();
