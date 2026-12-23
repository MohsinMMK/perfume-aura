/**
 * Catalog steps behind the owner's catalog actions in `commerce.ts`, which
 * authorize first. Not a "use server" file.
 */
import { randomUUID } from "node:crypto";
import {
  and,
  availableToOrder,
  commerceCollectionProducts,
  commerceCollections,
  db,
  eq,
  inArray,
  ne,
  opsAuditEvents,
  postgresConstraint,
  productMedia,
  productPublications,
  productSeries,
  products,
  productVariants,
  sql,
  variantPrices,
} from "@perfume-aura/db";
import { z } from "zod";
import type { ReviewedPublicationContent } from "./catalog-approval-policy";
import { CommerceRefusal } from "./commerce-refusal";
import { safeAuditMetadata } from "./ops-audit";

const STOREFRONT_ORIGIN = "https://perfumeaura.com";
const MAXIMUM_PHOTO_BYTES = 5 * 1024 * 1024;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const productPhotoSchema = z.object({
  productId: z.string().uuid(),
  path: z.string().trim().max(240)
    .regex(/^\/images\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.webp$/, "Use a path like /images/azure-tides-50ml.webp."),
  altText: z.string().trim().min(5, "Describe the photo in a few words.").max(500),
});
export type ProductPhotoInput = z.infer<typeof productPhotoSchema>;

/** Pixel size from a WebP header (lossy, lossless or extended), or null. */
export function readWebpSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WEBP") return null;
  const uint24 = (offset: number) => view.getUint16(offset, true) + (view.getUint8(offset + 2) << 16);
  switch (tag(12)) {
    case "VP8X": return { width: uint24(24) + 1, height: uint24(27) + 1 };
    case "VP8L": {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8 ": return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    default: return null;
  }
}

/** Two perfumes cannot share one website address; any other error is not this one. */
export function takenAddressRefusal(error: unknown): CommerceRefusal | null {
  if (postgresConstraint(error) !== "product_publications_public_slug_unique") return null;
  return new CommerceRefusal(
    "Another perfume already uses this website address. Choose a different one.",
    ["publicSlug"],
    "Used by another perfume.",
  );
}

/** Reads the photo from the live storefront, so a wrong path cannot be saved. */
async function readLivePhotoSize(path: string) {
  let response: Response;
  let bytes: Uint8Array;
  try {
    response = await fetch(`${STOREFRONT_ORIGIN}${path}`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (response.ok && Number(response.headers.get("content-length") ?? 0) > MAXIMUM_PHOTO_BYTES) {
      throw new CommerceRefusal("The photo is larger than 5 MB.", ["path"]);
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof CommerceRefusal) throw error;
    throw new CommerceRefusal("The website did not answer, so the photo could not be checked. Try again.");
  }
  if (response.status === 404) throw new CommerceRefusal("The website has no photo at this path. The photo must be put on the website first.", ["path"]);
  const size = response.ok ? readWebpSize(bytes) : null;
  if (!size || size.width < 1 || size.height < 1) throw new CommerceRefusal("The website has no WebP photo at this path.", ["path"]);
  return size;
}

/**
 * Sets the pack photo shoppers see first. A new or changed photo is always
 * unapproved, so the product leaves the storefront until it is approved.
 */
export async function setProductPhoto(input: ProductPhotoInput, userId: string): Promise<void> {
  const size = await readLivePhotoSize(input.path);
  await db.transaction(async (transaction) => {
    const [product] = await transaction.select({ id: products.id }).from(products)
      .where(eq(products.id, input.productId)).for("update").limit(1);
    if (!product) throw new CommerceRefusal("This perfume was not found.");
    const mainPhoto = and(eq(productMedia.productId, product.id), eq(productMedia.position, 0));
    const [current] = await transaction.select({
      id: productMedia.id, storageKey: productMedia.storageKey, altText: productMedia.altText, kind: productMedia.kind,
    }).from(productMedia).where(mainPhoto).for("update").limit(1);
    if (current?.kind === "pack" && current.storageKey === input.path && current.altText === input.altText) return;
    const id = current?.id ?? randomUUID();
    const values = {
      kind: "pack" as const, storageKey: input.path, altText: input.altText, ...size,
      approvedAt: null, approvalReference: null, updatedAt: new Date(),
    };
    if (current) await transaction.update(productMedia).set(values).where(eq(productMedia.id, id));
    else await transaction.insert(productMedia).values({ id, productId: product.id, position: 0, ...values });
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId: userId,
      action: "commerce.catalog.photo_set",
      targetType: "product_media",
      targetId: id,
      metadata: safeAuditMetadata({ from_path: current?.storageKey ?? null, to_path: input.path }),
    });
  });
}

/**
 * Everything still missing before a product may be approved or published.
 * A product already on sale may sell out, so `isStockRequired` is only for the
 * first approval (CAT-003).
 */
export async function findPublicationBlockers(
  transaction: Transaction,
  productId: string,
  content: ReviewedPublicationContent,
  isStockRequired: boolean,
): Promise<string[]> {
  const [product] = await transaction.select({ status: products.status }).from(products).where(eq(products.id, productId)).limit(1);
  const variants = await transaction.select({
    sizeMl: productVariants.sizeMl,
    costMinor: productVariants.costCents,
    retailMinor: productVariants.retailCents,
    amountMinor: variantPrices.amountMinor,
    isActive: variantPrices.active,
    isApproved: sql<boolean>`${variantPrices.approvedAt} is not null and ${variantPrices.approvalReference} is not null`,
    available: availableToOrder(productVariants.id),
  }).from(productVariants)
    .leftJoin(variantPrices, eq(variantPrices.variantId, productVariants.id))
    .where(and(eq(productVariants.productId, productId), eq(productVariants.status, "active")))
    .orderBy(productVariants.sizeMl);
  const media = await transaction.select({
    kind: productMedia.kind,
    position: productMedia.position,
    isApproved: sql<boolean>`${productMedia.approvedAt} is not null and ${productMedia.approvalReference} is not null and btrim(${productMedia.altText}) <> ''`,
  }).from(productMedia).where(eq(productMedia.productId, productId));

  const blockers: string[] = [];
  const emptyFields = [
    ...Object.entries(content.contentFields).filter(([, value]) => !value).map(([field]) => field),
    ...(["topNotes", "heartNotes", "baseNotes"] as const).filter((field) => !content[field]?.length),
  ].map(readableField);
  if (emptyFields.length > 0) blockers.push(`fill in ${emptyFields.join(", ")}`);
  if (product?.status !== "active") blockers.push("the perfume is archived");
  if (variants.length === 0) blockers.push("it has no active size");
  for (const variant of variants) {
    const size = `${variant.sizeMl} ml`;
    if (variant.retailMinor <= 0) blockers.push(`${size} has no price`);
    // Only a row older than the shared price writer; saving its price repairs it.
    else if (variant.amountMinor !== variant.retailMinor || !variant.isApproved) blockers.push(`${size} needs its price saved again`);
    else if (!variant.isActive) blockers.push(`${size} is not for sale on the website`);
    if (variant.costMinor <= 0) blockers.push(`${size} has no cost`);
    if (isStockRequired && Number(variant.available) <= 0) blockers.push(`${size} has no stock`);
  }
  if (!media.some((asset) => asset.kind === "pack" && asset.position === 0)) blockers.push("it has no main photo");
  if (media.some((asset) => !asset.isApproved)) blockers.push("a photo is not approved");
  return blockers;
}

const FIELD_WORDS: Readonly<Record<string, string>> = {
  publicName: "name",
  publicSlug: "web address",
  longevityGuidance: "how long it lasts",
  usageInstructions: "how to use",
  seoTitle: "search title",
  seoDescription: "search description",
};

/** A form field as staff read it: "scentFamily" is "scent family". */
export function readableField(field: string): string {
  return FIELD_WORDS[field] ?? field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
}

/** Title and text of a series page; the storefront hides a page without them. */
function seriesPageText(slug: string, seriesName: string) {
  const name = slug === "signature" ? "Signature Series" : `${seriesName} collection`;
  const description = `${name} fragrances from Perfume Aura, with sizes and prices.`;
  return { name, description, seoTitle: name, seoDescription: description };
}

/** Drops the perfume from every series page except the one to keep. */
async function leaveSeriesCollections(transaction: Transaction, productId: string, keepCollectionId?: string): Promise<void> {
  const seriesCollections = transaction.select({ id: commerceCollections.id }).from(commerceCollections)
    .innerJoin(productSeries, eq(productSeries.slug, commerceCollections.slug));
  await transaction.delete(commerceCollectionProducts).where(and(
    eq(commerceCollectionProducts.productId, productId),
    keepCollectionId ? ne(commerceCollectionProducts.collectionId, keepCollectionId) : undefined,
    inArray(commerceCollectionProducts.collectionId, seriesCollections),
  ));
}

/**
 * Lists a published product under its series page (/collections/signature or
 * /collections/inspired) and drops any earlier series. A product without a
 * series is on no series page.
 */
export async function placeInSeriesCollection(transaction: Transaction, productId: string): Promise<void> {
  const [series] = await transaction.select({ slug: productSeries.slug, name: productSeries.name }).from(products)
    .innerJoin(productSeries, eq(productSeries.id, products.seriesId))
    .where(eq(products.id, productId)).limit(1);
  if (!series) return leaveSeriesCollections(transaction, productId);
  await transaction.insert(commerceCollections)
    .values({ slug: series.slug, status: "published", ...seriesPageText(series.slug, series.name) })
    .onConflictDoNothing({ target: commerceCollections.slug });
  const [collection] = await transaction.select({ id: commerceCollections.id }).from(commerceCollections)
    .where(eq(commerceCollections.slug, series.slug)).for("update").limit(1);
  if (!collection) throw new Error("Series collection was not saved");
  await leaveSeriesCollections(transaction, productId, collection.id);
  await transaction.insert(commerceCollectionProducts).values({
    collectionId: collection.id,
    productId,
    position: sql`(select coalesce(max(position) + 1, 0) from commerce_collection_products where collection_id = ${collection.id})`,
  }).onConflictDoNothing({ target: [commerceCollectionProducts.collectionId, commerceCollectionProducts.productId] });
}

/**
 * Call in the transaction that changed a product's series. Only a published
 * product is listed under the new series; any other just leaves the old one.
 */
export async function moveSeriesCollection(transaction: Transaction, productId: string): Promise<void> {
  const [publication] = await transaction.select({ status: productPublications.status }).from(productPublications)
    .where(eq(productPublications.productId, productId)).limit(1);
  if (publication?.status === "published") await placeInSeriesCollection(transaction, productId);
  else await leaveSeriesCollections(transaction, productId);
}
