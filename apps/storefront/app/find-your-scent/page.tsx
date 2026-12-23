import type { Metadata } from "next";
import { HeaderBand } from "@/components/header-band";
import { ScentFinder } from "@/components/scent-finder";
import { getStorefrontProducts } from "@/lib/catalog";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Find your scent", alternates: { canonical: "/find-your-scent" }, robots: noIndexRobots };

export default async function FindYourScentPage() {
  const products = (await getStorefrontProducts())
    .filter((product) => product.publicationState === "published")
    .map((product) => ({
      slug: product.slug,
      name: product.name,
      family: product.family,
      intensity: product.intensity,
      occasion: product.occasion,
      notes: product.notes,
    }));
  return (
    <section className="min-h-[75svh] bg-[var(--aura-ivory)] px-[var(--aura-gutter)] pb-20 pt-28 text-[var(--aura-ink)] lg:px-[var(--aura-gutter-lg)] lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-5xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Scent finder</p>
        <h1 className="font-display mt-3 max-w-[11ch] text-[clamp(5rem,11vw,11rem)] leading-[0.74]">Begin with a feeling.</h1>
        <p className="mt-6 max-w-2xl text-sm leading-6 text-[#5f584f]">
          A short path from mood to scent. The finder stays quiet until there are enough complete scent details to make a useful recommendation.
        </p>
        <ScentFinder products={products} />
      </div>
    </section>
  );
}
