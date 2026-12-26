import type { ComponentProps } from "react";
import type { StorefrontProduct } from "@/lib/catalog";
import { InteractiveProductCard } from "./product-card";

/**
 * The product card for every page. It sends the browser only the fields the
 * card shows: a listing repeats them for each product, and the full record
 * also carries the story, notes and search text.
 */
export function ProductCard({
  product,
  ...options
}: Omit<ComponentProps<typeof InteractiveProductCard>, "product"> &
  Readonly<{ product: StorefrontProduct }>) {
  return (
    <InteractiveProductCard
      {...options}
      product={{
        id: product.id,
        slug: product.slug,
        name: product.name,
        eyebrow: product.eyebrow,
        collectionSlug: product.collectionSlug,
        publicationState: product.publicationState,
        image: product.image,
        cardImage: product.cardImage,
        imageAlt: product.imageAlt,
        variants: product.variants,
      }}
    />
  );
}
