import { createHash } from "node:crypto";

/** A stable UUID for a catalog key, so every tool derives the same row ID. */
export function deterministicUuid(key: string): string {
  const hex = createHash("sha256").update(key).digest("hex").slice(0, 32).split("");
  hex[12] = "4";
  hex[16] = ["8", "9", "a", "b"][Number.parseInt(hex[16] ?? "0", 16) % 4] ?? "8";
  return `${hex.slice(0, 8).join("")}-${hex.slice(8, 12).join("")}-${hex.slice(12, 16).join("")}-${hex.slice(16, 20).join("")}-${hex.slice(20).join("")}`;
}

/** `products.id` for a source key such as `main_list:1`. */
export function catalogProductId(sourceKey: string): string {
  return deterministicUuid(`product:${sourceKey}`);
}

/**
 * `product_variants.id` for one listed size. The key is the listing's own
 * variant ID (`main_list:1:30`), not the SKU, which staff may change.
 */
export function listingVariantId(sourceKey: string, sizeMl: number): string {
  return deterministicUuid(`listing-variant:${sourceKey}:${sizeMl}`);
}
