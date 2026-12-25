/**
 * Catalog steps against a guarded disposable loopback PostgreSQL database: a
 * photo is read from the storefront and saved unapproved, every missing step is
 * named, and publishing fills the product's series page.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { after, before, describe, it, mock } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";
import type { ReviewedPublicationContent } from "./catalog-approval-policy";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const content: ReviewedPublicationContent = {
  topNotes: ["Bergamot"], heartNotes: ["Rose"], baseNotes: ["Oud"],
  contentFields: {
    audience: "Everyone", concentration: "Parfum", ingredients: "Alcohol", intensity: "Bold", longevityGuidance: "Varies",
    longDescription: "Long", occasion: "Evening", publicName: "Test", publicSlug: "test", scentFamily: "Woody", season: "Winter",
    seoDescription: "Seo", seoTitle: "Seo", shortDescription: "Short", sillage: "Moderate", usageInstructions: "Spray",
  },
};

describe("Ops catalog steps", { concurrency: false }, () => {
  let database: typeof import("@perfume-aura/db");
  let catalog: typeof import("./commerce-catalog");
  let refusal: typeof import("./commerce-refusal");
  let photo: Buffer;
  let served: () => Response;
  const suffix = randomUUID().slice(0, 8);
  let productId = "";
  let variantId = "";
  const userId = `catalog-owner-${suffix}`;

  before(async () => {
    database = await import("@perfume-aura/db");
    catalog = await import("./commerce-catalog");
    refusal = await import("./commerce-refusal");
    photo = await readFile(new URL("../../storefront/public/images/bottle-50ml.webp", import.meta.url));
    mock.method(globalThis, "fetch", async (input: string) => {
      assert.ok(input.startsWith("https://perfumeaura.com/images/"));
      return served();
    });
    const { db, eq, productSeries, products, productVariants, user } = database;
    await db.insert(user).values({ id: userId, name: "Owner", email: `${userId}@example.invalid`, emailVerified: true });
    const [series] = await db.select({ id: productSeries.id }).from(productSeries).where(eq(productSeries.slug, "signature"));
    assert.ok(series);
    const [product] = await db.insert(products).values({ name: `Photo ${suffix}`, slug: `photo-${suffix}`, seriesId: series.id, status: "active" }).returning({ id: products.id });
    assert.ok(product);
    productId = product.id;
    const [variant] = await db.insert(productVariants).values({ productId, sku: `PHOTO-${suffix}`, sizeMl: 50, status: "active" }).returning({ id: productVariants.id });
    assert.ok(variant);
    variantId = variant.id;
  });
  after(async () => {
    mock.restoreAll();
    await database.pool.end();
  });

  const media = () => database.db.select().from(database.productMedia).where(database.eq(database.productMedia.productId, productId));
  const input = (path: string, altText = "Bottle on a dark table") => ({ productId, path, altText });
  const blockers = (value = content, isStockRequired = true) =>
    database.db.transaction((transaction) => catalog.findPublicationBlockers(transaction, productId, value, isStockRequired));

  it("accepts only a storefront photo path", () => {
    const accepts = (path: string) => catalog.productPhotoSchema.safeParse(input(path)).success;
    assert.equal(accepts("/images/signature/night-oud.webp"), true);
    for (const path of ["//evil.example/a.webp", "https://evil.example/a.webp", "/images/../secret.webp", "/images/a.svg", "/images/a.webp?x=1", "/brand/a.webp"]) {
      assert.equal(accepts(path), false, path);
    }
  });

  it("refuses a photo the storefront does not serve and saves nothing", async () => {
    served = () => new Response(null, { status: 404 });
    await assert.rejects(catalog.setProductPhoto(input("/images/missing.webp"), userId), /no photo at this path/);
    served = () => new Response("<html>".repeat(20));
    await assert.rejects(catalog.setProductPhoto(input("/images/page.webp"), userId), /has no WebP photo/);
    assert.equal((await media()).length, 0);
  });

  it("saves the photo with its real size, and a changed photo loses its approval", async () => {
    served = () => new Response(new Uint8Array(photo));
    await catalog.setProductPhoto(input("/images/bottle-50ml.webp"), userId);
    const [saved] = await media();
    assert.ok(saved);
    assert.deepEqual([saved.kind, saved.position, saved.approvedAt], ["pack", 0, null]);
    assert.ok(saved.width > 100 && saved.height > 100);

    const { db, eq, productMedia } = database;
    await db.update(productMedia).set({ approvedAt: new Date(), approvalReference: "photo-ok" }).where(eq(productMedia.id, saved.id));
    await catalog.setProductPhoto(input("/images/bottle-50ml.webp"), userId);
    assert.ok((await media())[0]?.approvedAt, "saving the same photo changes nothing");
    await catalog.setProductPhoto(input("/images/bottle-100ml.webp"), userId);
    const after = await media();
    assert.equal(after.length, 1);
    assert.deepEqual([after[0]?.id, after[0]?.storageKey, after[0]?.approvedAt], [saved.id, "/images/bottle-100ml.webp", null]);
  });

  it("stores a photo from this device once, under the name of its content", async () => {
    const { db, eq, productPhotoFiles } = database;
    const upload = (bytes: Uint8Array<ArrayBuffer>) => catalog.uploadProductPhoto(
      { productId, altText: "Bottle on a dark table", photo: new Blob([bytes], { type: "text/html" }) }, userId);
    await assert.rejects(upload(new TextEncoder().encode("<html>".repeat(20))), /not a photo we can use/);
    // Its own bytes: another suite may already have stored the plain photo.
    const webp = new Uint8Array(Buffer.concat([photo, Buffer.from(suffix)]));
    await upload(webp);
    await upload(webp);
    const sha256 = createHash("sha256").update(webp).digest("hex");
    const [saved] = await media();
    assert.deepEqual([saved?.storageKey, saved?.approvedAt], [`/images/uploads/${sha256}.webp`, null]);
    const files = await db.select().from(productPhotoFiles).where(eq(productPhotoFiles.createdBy, userId));
    assert.deepEqual(files.map((file) => [file.sha256, file.contentType, file.width, file.height]), [[sha256, "image/webp", saved?.width, saved?.height]]);
    assert.ok(Buffer.from(webp).equals(files[0]!.content));
    assert.equal(catalog.uploadedPhotoSchema.safeParse({ productId, altText: "Bottle", photo: new Blob([]) }).success, false);
    assert.equal(catalog.uploadedPhotoSchema.safeParse({ productId, altText: "Bottle", photo: new Blob([new Uint8Array(901 * 1024)]) }).success, false);
    assert.equal(catalog.uploadedPhotoSchema.safeParse({ productId, altText: "Bottle", photo: "a.webp" }).success, false);
  });

  it("names every missing step, then none", async () => {
    const { db, eq, productMedia, productVariants, updateVariantPrice, variantPrices } = database;
    assert.deepEqual(await blockers({ ...content, topNotes: [], contentFields: { ...content.contentFields, scentFamily: null } }), [
      "fill in scent family, top notes", "50 ml has no price", "50 ml has no cost", "50 ml has no stock", "a photo is not approved",
    ]);
    const price = { actorUserId: userId, productId, variantId, retailCents: 120_000 };
    let { version } = await updateVariantPrice({ ...price, expectedVersion: 0, active: false });
    await db.update(productVariants).set({ costCents: 40_000 }).where(eq(productVariants.id, variantId));
    await db.update(productMedia).set({ approvedAt: new Date(), approvalReference: "photo-ok" }).where(eq(productMedia.productId, productId));
    assert.deepEqual(await blockers(), ["50 ml is not for sale on the website", "50 ml has no stock"]);
    await db.update(variantPrices).set({ approvedAt: null }).where(eq(variantPrices.variantId, variantId));
    assert.deepEqual(await blockers(content, false), ["50 ml needs its price saved again"], "a row older than the shared price writer");
    ({ version } = await updateVariantPrice({ ...price, expectedVersion: version, active: true }));
    assert.deepEqual(await blockers(content, false), [], "a product on sale may sell out");
    await db.update(productVariants).set({ quantityOnHand: 3 }).where(eq(productVariants.id, variantId));
    assert.deepEqual(await blockers(), []);
    // The website would hide a perfume that only has other sizes.
    await db.update(productVariants).set({ sizeMl: 12 }).where(eq(productVariants.id, variantId));
    assert.deepEqual(await blockers(), ["it needs a 30, 50, 100 or 105 ml size"]);
    await db.update(productVariants).set({ sizeMl: 50 }).where(eq(productVariants.id, variantId));
  });

  it("says when another perfume already has the website address", async () => {
    const { db, productPublications, products } = database;
    const publicSlug = `address-${suffix}`;
    const [first, second] = await db.insert(products).values(
      ["a", "b"].map((name) => ({ name: `Address ${name} ${suffix}`, slug: `address-${name}-${suffix}`, status: "active" as const })),
    ).returning({ id: products.id });
    assert.ok(first && second);
    const publish = (id: string) => db.insert(productPublications).values({ productId: id, publicName: "Address", publicSlug });
    await publish(first.id);
    await assert.rejects(publish(second.id), (error: unknown) => {
      const refused = catalog.takenAddressRefusal(error);
      assert.match(refused?.message ?? "", /already uses this website address/);
      assert.deepEqual(refused?.fields, ["publicSlug"]);
      return true;
    });
    assert.equal(catalog.takenAddressRefusal(new Error("something else")), null);
  });

  it("shows a refused price save as readable text", async () => {
    // tsx loads the package twice here, and commerce-refusal knows only the
    // errors of the required copy.
    const { db, eq, productVariants, updateVariantPrice, pool } =
      createRequire(import.meta.url)("@perfume-aura/db") as typeof database;
    const [variant] = await db.select({ version: productVariants.version }).from(productVariants).where(eq(productVariants.id, variantId));
    assert.ok(variant);
    const save = (expectedVersion: number, retailCents: number) => refusal.runCommerceChangeFor(() =>
      updateVariantPrice({ actorUserId: userId, productId, variantId, expectedVersion, retailCents, active: true }));
    assert.deepEqual(await save(variant.version - 1, 130_000), {
      ok: false, error: "This variant changed after you opened it. Reload and try again.",
    });
    assert.deepEqual(await save(variant.version, 0), {
      ok: false, error: 'A size on sale needs a price above ₹0. Set a price, or turn off "For sale on the website" in Website perfumes first.',
    });
    await pool.end();
  });

  it("lists the product once on its series page and moves it when the series changes", async () => {
    const { db, eq, commerceCollectionProducts, commerceCollections, productSeries, products } = database;
    const place = () => db.transaction((transaction) => catalog.placeInSeriesCollection(transaction, productId));
    const slugs = async () => (await db.select({ slug: commerceCollections.slug }).from(commerceCollectionProducts)
      .innerJoin(commerceCollections, eq(commerceCollections.id, commerceCollectionProducts.collectionId))
      .where(eq(commerceCollectionProducts.productId, productId))).map((row) => row.slug);
    await place();
    await place();
    assert.deepEqual(await slugs(), ["signature"]);
    const [page] = await db.select().from(commerceCollections).where(eq(commerceCollections.slug, "signature"));
    assert.ok(page?.status === "published" && page.seoTitle && page.seoDescription, "the storefront hides a page without them");

    const [inspired] = await db.select({ id: productSeries.id }).from(productSeries).where(eq(productSeries.slug, "inspired"));
    await db.update(products).set({ seriesId: inspired?.id }).where(eq(products.id, productId));
    await place();
    assert.deepEqual(await slugs(), ["inspired"]);

    await db.update(products).set({ seriesId: null }).where(eq(products.id, productId));
    await place();
    assert.deepEqual(await slugs(), [], "a perfume without a series is on no series page");
  });
});
