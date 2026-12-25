import { getStorefrontProducts } from "@/lib/catalog";
import { isPublicCatalogEnabled } from "@/lib/catalog-policy";
import { loadApprovedCommercePolicy } from "@/lib/commerce-policy";
import { createLlmsText } from "@/lib/llms";
import { getStorefrontOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  // Like the sitemap: open only once a perfume is really published.
  const isCatalogOpen = isPublicCatalogEnabled() &&
    (await getStorefrontProducts()).some((product) => product.publicationState === "published");
  const isCheckoutOpen = isCatalogOpen && (await loadApprovedCommercePolicy()) !== null;
  return new Response(createLlmsText(getStorefrontOrigin(), { isCatalogOpen, isCheckoutOpen }), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=0" },
  });
}
