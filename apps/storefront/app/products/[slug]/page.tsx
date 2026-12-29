import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { DeliveryTruck01Icon, PackageIcon, Shield01Icon } from "@hugeicons/core-free-icons";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@perfume-aura/ui/components/accordion";
import { DeliveryPinCheck } from "@/components/delivery-pin-check";
import { AddToCart } from "@/components/add-to-cart";
import { ProductScentNotes } from "@/components/product-scent-notes";
import { ProductCard } from "@/components/server-product-card";
import { findStorefrontProduct, getStorefrontProducts } from "@/lib/catalog";
import { loadApprovedCommercePolicy } from "@/lib/commerce-policy";
import { formatMoney, lowestPrice } from "@/lib/money";
import {
  describeNotes,
  resolveProductScent,
  selectRelatedProducts,
} from "@/lib/product-scent";
import { loadApprovedProductReviews } from "@/lib/public-catalog";
import {
  createProductStructuredData,
  createShareMetadata,
  serializeJsonLd,
  shareImageFor,
} from "@/lib/seo";
import { isPublicCatalogEnabled } from "@/lib/catalog-policy";
import { resolvePolicyOperator } from "@/lib/policy-publication";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Readonly<{ params: Promise<{ slug: string }> }>): Promise<Metadata> {
  const { slug } = await params;
  const product = await findStorefrontProduct(slug);
  if (!product) return { title: "Product unavailable" };
  const publicRelease = isPublicCatalogEnabled();
  return {
    title: product.seoTitle ?? product.name,
    description: product.seoDescription ?? product.summary,
    alternates: { canonical: `/products/${product.slug}` },
    robots: {
      index: publicRelease && product.publicationState === "published",
      follow: publicRelease && product.publicationState === "published",
    },
    ...createShareMetadata({
      path: `/products/${product.slug}`,
      title: product.seoTitle ?? product.name,
      description: product.seoDescription ?? product.summary,
      image: shareImageFor(product.socialImage, product.socialImageAlt),
    }),
  };
}

const galleryColors = {
  wine: "#4f1e25",
  blue: "#1b3d4d",
  blush: "#9c4d61",
  brass: "#be8d3f",
} as const;

const accordionTriggerClass =
  "min-h-16 px-5 font-display text-2xl hover:no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--aura-ink)]";

const productAssurances = [
  [PackageIcon, "Product details"],
  [Shield01Icon, "Availability checked"],
  [DeliveryTruck01Icon, "Delivery across India"],
] as const satisfies readonly (readonly [IconSvgElement, string])[];

export default async function ProductPage({ params }: Readonly<{ params: Promise<{ slug: string }> }>) {
  const { slug } = await params;
  const [product, commercePolicy] = await Promise.all([
    findStorefrontProduct(slug),
    loadApprovedCommercePolicy(),
  ]);
  if (!product) notFound();

  const fromPrice = lowestPrice(product.variants.map((variant) => variant.price));
  const [allProducts, approvedReviews] = await Promise.all([
    getStorefrontProducts(),
    product.publicationState === "published" ? loadApprovedProductReviews(product.id) : Promise.resolve([]),
  ]);
  const relatedProducts = selectRelatedProducts(product, allProducts);
  const productStructuredData = product.publicationState === "published"
    ? createProductStructuredData({
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.seoDescription ?? product.summary,
        image: product.socialImage,
        publicSku: product.publicSku,
        offers: commercePolicy ? product.variants.flatMap((variant) => variant.price
          ? [{ sizeMl: variant.sizeMl, sku: variant.sku, amountMinor: variant.price.amountMinor, isAvailable: variant.purchasable }]
          : []) : undefined,
      })
    : null;
  const scent = resolveProductScent(product);
  const notesSentence = scent ? describeNotes(scent) : null;
  const heroCards = [
    {
      label: scent?.reference ? "Scent inspiration" : "Scent profile",
      value: scent?.family ?? "Details coming soon",
      lines: scent?.groups.map((group) => `${group.title}: ${group.notes.slice(0, 3).join(", ")}`) ?? [],
    },
    {
      label: "Made for",
      value: scent?.madeFor ?? "Details coming soon",
      lines: scent?.madeForDetail ? [scent.madeForDetail] : [],
    },
  ];
  const inspiredByPrefix = "Inspired by ";
  const inspiredReferenceName =
    product.collectionSlug === "inspired" && product.name.startsWith(inspiredByPrefix)
      ? product.name.slice(inspiredByPrefix.length)
      : null;

  return (
    <>
      {productStructuredData ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(productStructuredData) }} /> : null}

      <section data-product-hero className="aura-product-hero grid bg-[var(--aura-ink)] text-[var(--aura-ivory)] sm:min-h-[100svh] sm:grid-rows-none lg:grid-cols-2 lg:grid-rows-1">
        <div
          data-product-gallery
          className="relative h-full overflow-hidden bg-[var(--aura-ink)] sm:h-auto sm:min-h-[52svh] lg:min-h-[100svh]"
        >
          <div
            data-product-image-frame
            className="absolute inset-x-2 bottom-2 top-[72px] overflow-hidden rounded-[var(--aura-radius)] sm:inset-0 sm:rounded-none"
            style={{ backgroundColor: galleryColors[product.accent] }}
          >
            {/* A small optimized copy fills the blurred mobile backdrop instead of the full-size original. */}
            <Image data-product-backdrop src={product.image} alt="" aria-hidden="true" fill sizes="64px" className="object-cover object-center sm:hidden" />
            <div className="absolute inset-0 bg-black/20 backdrop-blur-xl sm:hidden" aria-hidden="true" />
            <Image src={product.image} alt={product.imageAlt} fill loading="eager" fetchPriority="high" sizes="(max-width: 639px) calc(100vw - 0.5rem), (max-width: 1024px) 100vw, 50vw" className="object-contain object-center sm:object-cover" />
          </div>
          <div className="absolute inset-x-3 bottom-2 flex items-center justify-between text-[0.56rem] font-semibold uppercase tracking-[0.12em] text-white drop-shadow-[0_1px_8px_rgba(16,11,6,.9)] sm:inset-x-4 sm:bottom-4 sm:text-[0.58rem] sm:tracking-[0.15em]">
            <span>Perfume Aura</span>
            <span>{product.publicationState === "design_preview" ? "Preview" : "Perfume Aura edition"}</span>
          </div>
        </div>

        <div className="aura-product-info-panel flex min-h-0 items-stretch px-5 sm:items-end sm:px-10 sm:py-12 lg:min-h-[100svh] lg:items-stretch lg:px-3 lg:pb-3 lg:pt-24 xl:px-5">
          <div className="flex min-h-0 w-full flex-col">
            <div className="lg:flex lg:flex-1 lg:flex-col lg:justify-center lg:text-center">
              <Link href="/shop" className="aura-product-breadcrumb inline-flex min-h-11 items-center font-display text-sm text-[color:rgb(245_228_199_/_62%)] underline-offset-8 hover:underline sm:text-lg lg:self-center">Shop / {product.collectionSlug === "signature" ? "Signature" : product.collectionSlug === "inspired" ? "Inspired" : product.collectionSlug === "unknown" ? "Unknown" : "Collection"}</Link>
              <h1 className="aura-product-title font-display mt-2 text-[clamp(2.25rem,10vw,2.75rem)] leading-[0.86] text-balance sm:mt-1 sm:text-[clamp(3.6rem,7vw,7.8rem)] sm:leading-[0.77] lg:mx-auto lg:max-w-[8.5ch]">
                {inspiredReferenceName ? (
                  <>
                    <span className="text-outline whitespace-nowrap">Inspired by</span>{" "}
                    <span>{inspiredReferenceName}</span>
                  </>
                ) : product.name}
              </h1>
              <p className="aura-product-summary mt-2 hidden max-w-xl text-xs leading-4 text-[color:rgb(245_228_199_/_62%)] min-[360px]:line-clamp-2 sm:mt-3 sm:block sm:text-sm sm:leading-6 lg:mx-auto lg:max-w-[30rem]">{product.summary}</p>
            </div>
            <p className="font-display mt-3 text-2xl sm:mt-4 sm:text-4xl lg:mt-5 lg:px-2">{fromPrice ? `From ${formatMoney(fromPrice)}` : "Price not available yet"}</p>

            <div className="aura-product-purchase-grid mt-3 grid min-h-0 flex-1 grid-cols-2 gap-[var(--aura-gap)] sm:mt-5 sm:flex-none lg:mt-6">
              {heroCards.map((card) => (
                <div key={card.label} className="hidden min-h-28 flex-col justify-between rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] p-4 sm:flex lg:min-h-40 lg:p-5">
                  <p className="text-[0.58rem] font-semibold uppercase tracking-[0.18em] text-[var(--aura-text-muted-on-ink)]">{card.label}</p>
                  <div className="mt-3 sm:mt-4">
                    <p className="font-display text-[1.35rem] leading-none sm:text-2xl lg:text-[2rem]">{card.value}</p>
                    {card.lines.length > 0 ? (
                      <ul className="mt-3 grid gap-1 text-xs leading-5 text-[color:rgb(245_228_199_/_70%)]">
                        {card.lines.map((line) => <li key={line}>{line}</li>)}
                      </ul>
                    ) : null}
                  </div>
                </div>
              ))}

              <div className="col-span-2 hidden min-h-40 grid-cols-3 overflow-hidden rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] text-center sm:grid sm:col-span-1">
                {productAssurances.map(([icon, label]) => (
                  <div key={label} className="grid place-items-center border-r border-[color:var(--aura-rule)] px-2 py-5 last:border-r-0">
                    <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-7" />
                    <span className="text-[0.58rem] uppercase tracking-[0.1em] text-[color:rgb(245_228_199_/_55%)]">{label}</span>
                  </div>
                ))}
              </div>

              <AddToCart product={product} />
            </div>
          </div>
        </div>
      </section>

      <section data-mobile-product-chapter className="relative bg-[var(--aura-ink)] pt-5 text-[var(--aura-ivory)] sm:hidden">
        <div className="px-5 pb-3">
          <div className="grid grid-cols-2 gap-[var(--aura-gap)]">
            {heroCards.map((card) => (
              <div key={card.label} className="flex min-h-24 flex-col justify-between rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] p-3">
                <p className="text-[0.58rem] font-semibold uppercase tracking-[0.18em] text-[var(--aura-text-muted-on-ink)]">{card.label}</p>
                <div className="mt-3">
                  <p className="font-display text-[1.35rem] leading-none">{card.value}</p>
                  {card.lines.length > 0 ? (
                    <ul className="mt-2 grid gap-1 text-xs leading-4 text-[color:rgb(245_228_199_/_70%)]">
                      {card.lines.map((line) => <li key={line}>{line}</li>)}
                    </ul>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="mx-5 mb-10 grid min-h-24 grid-cols-3 overflow-hidden rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] text-center">
          {productAssurances.map(([icon, label]) => (
            <div key={label} className="grid place-items-center border-r border-[color:var(--aura-rule)] px-2 py-3 last:border-r-0">
              <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-6" />
              <span className="text-[0.56rem] uppercase tracking-[0.08em] text-[color:rgb(245_228_199_/_55%)]">{label}</span>
            </div>
          ))}
        </div>
      </section>

      {scent ? <ProductScentNotes scent={scent} /> : null}

      <section className="relative min-h-[92svh] overflow-hidden bg-[var(--aura-ink)] px-[var(--aura-gutter)] py-24 text-[var(--aura-ivory)] sm:border-y sm:border-dashed sm:border-[color:var(--aura-rule)] lg:px-[var(--aura-gutter-lg)] lg:py-36">
        <div className="pointer-events-none absolute -right-12 top-[22%] h-[28rem] w-[22rem] rotate-6 overflow-hidden rounded-[1.25rem] opacity-55 lg:right-[8%]" aria-hidden="true">
          <Image data-motion-parallax src="/images/bottle-detail.webp" alt="" fill sizes="22rem" className="object-cover" />
        </div>
        <div className="relative z-10 mx-auto max-w-[94rem]">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--aura-text-muted-on-ink)]">Behind the bottle</p>
          <h2 data-motion-copy className="font-display mt-8 max-w-[8ch] text-[clamp(3.6rem,18.5vw,5.2rem)] leading-[0.72] sm:text-[clamp(5.2rem,13vw,13rem)]">The scent you did not know the room remembered</h2>
          <p className="ml-auto mt-16 max-w-xl text-lg leading-8 text-[color:rgb(245_228_199_/_65%)]">{notesSentence ? `${notesSentence} ` : ""}{product.story}</p>
        </div>
      </section>

      <section className="bg-[var(--aura-ivory)] px-[var(--aura-gutter)] py-20 text-[var(--aura-ink)] lg:px-[var(--aura-gutter-lg)] lg:py-32">
        <div className="mx-auto max-w-[82rem]">
          <p className="text-center text-xs font-semibold uppercase tracking-[0.2em] text-[var(--aura-text-muted-on-ivory)]">The composition record</p>
          <h2 className="font-display mx-auto mt-4 max-w-[11ch] text-center text-[clamp(5rem,11vw,11rem)] leading-[0.75]">Built from the detail up</h2>
          <Accordion className="mx-auto mt-14 max-w-4xl rounded-none border-black/25">
            <AccordionItem value="profile" className="border-black/20 data-open:bg-black/5">
              <AccordionTrigger className={accordionTriggerClass}>Scent profile</AccordionTrigger>
              <AccordionContent className="px-5 text-black/62">{product.publicationState === "published" ? `${product.family} · ${product.concentration} · ${product.intensity}. For ${product.audience}; ${product.occasion}; ${product.season}. Top: ${product.notes.top.join(", ")}. Heart: ${product.notes.heart.join(", ")}. Base: ${product.notes.base.join(", ")}. ${product.longevity} Sillage: ${product.sillage}.` : scent && scent.groups.length > 0 ? (
                <>
                  {scent.reference ? <p>Published notes of {scent.reference.name}{scent.reference.version ? ` (${scent.reference.version})` : ""}, the fragrance that inspired this one.</p> : null}
                  {scent.family ? <p>Scent family: {scent.family}.</p> : null}
                  {scent.groups.map((group) => <p key={group.stage}>{group.title}: {group.notes.join(", ")}.</p>)}
                </>
              ) : "Scent profile details are coming soon."}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="wear" className="border-black/20 data-open:bg-black/5">
              <AccordionTrigger className={accordionTriggerClass}>How to wear it</AccordionTrigger>
              <AccordionContent className="px-5 text-black/62">
                <p>Start with one or two sprays on clean, dry skin and let them dry without rubbing. Give the scent an hour before you judge it or add more.</p>
                <p>Heat and humidity can make a perfume feel stronger. Read our guides to <Link href="/guides/perfume-for-hyderabad-weather" className="underline underline-offset-4">Hyderabad weather</Link> and <Link href="/guides/perfume-for-occasions" className="underline underline-offset-4">occasions</Link>.</p>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="ingredients" className="border-black/20 data-open:bg-black/5">
              <AccordionTrigger className={accordionTriggerClass}>Ingredients and usage</AccordionTrigger>
              <AccordionContent className="px-5 text-black/62">{product.publicationState === "published" ? `${product.ingredients} ${product.usage}` : "Ingredients, warnings, and usage details are coming soon."}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="delivery" className="data-open:bg-black/5">
              <AccordionTrigger className={accordionTriggerClass}>Delivery and returns</AccordionTrigger>
              <AccordionContent className="px-5 text-black/62">{commercePolicy ? `${commercePolicy.deliveryArea} ${commercePolicy.deliveryEstimate} ${commercePolicy.cancellationSummary} ${commercePolicy.returnsSummary}` : resolvePolicyOperator() ? (
                <>Online checkout is not open yet. Read how <Link href="/shipping" className="underline underline-offset-4">delivery</Link> and <Link href="/returns" className="underline underline-offset-4">returns</Link> will work.</>
              ) : "Shipping, cancellation, and return details are not available yet."}</AccordionContent>
            </AccordionItem>
          </Accordion>
          {commercePolicy ? <DeliveryPinCheck className="mx-auto mt-8 max-w-4xl" /> : null}
        </div>
      </section>

      {relatedProducts.length > 0 ? (
        <section className="bg-[var(--aura-ink)] px-[var(--aura-gutter)] py-20 text-[var(--aura-ivory)] lg:px-[var(--aura-gutter-lg)] lg:py-28">
          <div className="mx-auto max-w-[94rem]">
            <h2 className="font-display text-[clamp(5rem,11vw,11rem)] leading-[0.74]">Choose another aura</h2>
            <div className="aura-product-grid mt-12 grid gap-[var(--aura-gap)] lg:gap-[var(--aura-gap-lg)]">{relatedProducts.map((relatedProduct) => <ProductCard key={relatedProduct.id} product={relatedProduct} />)}</div>
          </div>
        </section>
      ) : null}

      {approvedReviews.length > 0 ? (
        <section className="bg-[var(--aura-ink)] px-5 py-20 text-[var(--aura-ivory)] sm:px-8 lg:px-10 lg:py-28">
          <div className="mx-auto max-w-[94rem]">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--aura-text-muted-on-ink)]">Verified purchases</p>
            <h2 className="font-display mt-3 text-7xl sm:text-9xl">Reviews</h2>
            <div className="mt-9 grid gap-[var(--aura-gap)] md:grid-cols-3 lg:gap-[var(--aura-gap-lg)]">{approvedReviews.map((review) => <article key={review.id} className="rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] p-6"><p className="font-display text-2xl">{review.rating}/5</p><h3 className="mt-5 font-display text-2xl">{review.title ?? "Verified review"}</h3><p className="mt-3 text-sm leading-6 text-[color:rgb(245_228_199_/_60%)]">{review.body}</p></article>)}</div>
          </div>
        </section>
      ) : null}
    </>
  );
}
