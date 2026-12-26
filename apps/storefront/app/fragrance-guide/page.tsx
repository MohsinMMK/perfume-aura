import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import { cn } from "@perfume-aura/ui/lib/utils";
import { DiscoveryGuideLinks } from "@/components/discovery-guide-links";
import { ProductCard } from "@/components/server-product-card";
import { getStorefrontProducts } from "@/lib/catalog";
import {
  countScentGuideOption,
  describeScentGuideQuery,
  emptyScentGuideQuery,
  isScentGuideQueryActive,
  parseScentGuideQuery,
  scentFamilyDetails,
  scentGuideHref,
  scentMomentLabels,
  scentWeatherLabels,
  selectScentGuideProducts,
  type ScentGuideAxis,
  type ScentGuideQuery,
} from "@/lib/scent-guide-query";
import {
  scentFamilies,
  scentMoments,
  scentProfileBySlug,
  scentWeathers,
} from "@/lib/scent-profile";
import {
  createFragranceGuideStructuredData,
  createShareMetadata,
  fragranceGuideDescription,
  fragranceGuideTitle,
  serializeJsonLd,
} from "@/lib/seo";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  searchParams,
}: Readonly<{ searchParams: SearchParams }>): Promise<Metadata> {
  // Filtered views repeat the base page, so only the base page is indexed.
  const indexable = !isScentGuideQueryActive(parseScentGuideQuery(await searchParams));
  return {
    title: fragranceGuideTitle,
    description: fragranceGuideDescription,
    alternates: { canonical: "/fragrance-guide" },
    robots: { index: indexable, follow: true },
    ...createShareMetadata({
      path: "/fragrance-guide",
      title: fragranceGuideTitle,
      description: fragranceGuideDescription,
    }),
  };
}

const quickAnswers = [
  ["Which perfume is best for beginners?", "There is no universal beginner perfume. Start with a familiar mood and compare a small number of clearly different families."],
  ["Does a stronger scent always last longer?", "No. Perceived strength and wear time are different, and both depend on the composition, amount applied, environment, and individual perception."],
  ["Can climate change how perfume feels?", "Yes. Heat and humidity can change how quickly a fragrance seems to project or develop, so test it in conditions similar to where you will wear it."],
] as const;

const chipClassName =
  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[var(--aura-radius)] border px-4 font-display text-base uppercase leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ivory)]";
const idleChipClassName =
  "border-[color:var(--aura-rule)] text-[var(--aura-ivory)] hover:border-[var(--aura-ivory)]";

type ChipOption = Readonly<{ key: string; label: string; href: string; count: number; selected: boolean }>;

function ChipGroup({ label, options }: Readonly<{ label: string; options: readonly ChipOption[] }>) {
  return (
    <div className="grid gap-3 lg:grid-cols-[8rem_1fr] lg:items-center">
      <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-[var(--aura-brass)]">{label}</p>
      {/* One scrolling row on phones, padded so focus rings are not clipped; wraps once there is room. */}
      <ul aria-label={label} className="-mx-[var(--aura-gutter)] flex gap-2 overflow-x-auto px-[var(--aura-gutter)] py-1.5 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:py-0">
        {options.map((option) => (
          <li key={option.key} className="shrink-0">
            {option.count === 0 && !option.selected ? (
              <span aria-disabled="true" className={cn(chipClassName, idleChipClassName, "pointer-events-none opacity-35")}>
                {option.label}
                <span className="font-sans text-xs font-medium normal-case opacity-65">0</span>
              </span>
            ) : (
              <Link
                href={option.href}
                scroll={false}
                prefetch={false}
                aria-current={option.selected ? "true" : undefined}
                className={cn(chipClassName, option.selected ? "aura-cream-action" : idleChipClassName)}
              >
                {option.label}
                <span className="font-sans text-xs font-medium normal-case opacity-65">{option.count}</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function axisOptions<A extends ScentGuideAxis>(
  products: readonly Readonly<{ slug: string }>[],
  query: ScentGuideQuery,
  axis: A,
  values: readonly NonNullable<ScentGuideQuery[A]>[],
  labelOf: (value: NonNullable<ScentGuideQuery[A]>) => string,
  allLabel: string,
): ChipOption[] {
  return [
    {
      key: "all",
      label: allLabel,
      href: scentGuideHref({ ...query, [axis]: null }),
      count: selectScentGuideProducts(products, { ...query, [axis]: null }).length,
      selected: query[axis] == null,
    },
    ...values.map((value) => ({
      key: value,
      label: labelOf(value),
      // Choosing the selected value again clears it.
      href: scentGuideHref({ ...query, [axis]: query[axis] === value ? null : value }),
      count: countScentGuideOption(products, query, axis, value),
      selected: query[axis] === value,
    })),
  ];
}

function Eyebrow({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--aura-brass)]">{children}</p>;
}

export default async function FragranceGuidePage({
  searchParams,
}: Readonly<{ searchParams: SearchParams }>) {
  const structuredData = createFragranceGuideStructuredData();
  const query = parseScentGuideQuery(await searchParams);
  const products = await getStorefrontProducts();
  const tagged = products.filter((product) => scentProfileBySlug[product.slug]);
  const inspiredCount = products.filter((product) => product.collectionSlug === "inspired").length;
  const active = isScentGuideQueryActive(query);
  const results = active ? selectScentGuideProducts(tagged, query) : [];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />

      <article className="bg-[var(--aura-ink)] text-[var(--aura-ivory)]">
        <header className="px-[var(--aura-gutter)] pb-12 pt-32 lg:px-[var(--aura-gutter-lg)] lg:pb-16 lg:pt-40">
          <div className="mx-auto max-w-[94rem]">
            <Eyebrow>Perfume Aura scent guide</Eyebrow>
            <h1 data-motion-copy className="font-display mt-5 text-[clamp(4rem,12.5vw,13rem)] leading-[0.74]">
              Find your <span className="text-outline">scent</span>
            </h1>
            <div className="mt-10 grid gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-end lg:gap-[var(--aura-gap-lg)]">
              <p className="max-w-2xl text-base leading-8 text-[color:rgb(245_228_199_/_76%)] sm:text-lg sm:leading-9">
                Want something woody, fresh or sweet? Pick a family, the weather you will wear it in and the time of day, and see every matching scent in the collection.
              </p>
              <p className="max-w-xl text-sm leading-7 text-[color:rgb(245_228_199_/_60%)] lg:justify-self-end">
                Tags describe the original fragrance each Inspired scent references, from public fragrance-community data. {tagged.length} of {inspiredCount} Inspired scents are tagged so far.
              </p>
            </div>
          </div>
        </header>

        <section id="browse" aria-labelledby="browse-heading" className="scroll-mt-24 border-t border-dashed border-[color:var(--aura-rule)] px-[var(--aura-gutter)] py-14 lg:px-[var(--aura-gutter-lg)] lg:py-20">
          <div className="mx-auto max-w-[94rem]">
            <nav aria-label="Scent guide filters" className="grid gap-5">
              <ChipGroup
                label="Family"
                options={axisOptions(tagged, query, "family", scentFamilies, (value) => scentFamilyDetails[value].label, "All families")}
              />
              <ChipGroup
                label="Weather"
                options={axisOptions(tagged, query, "weather", scentWeathers, (value) => scentWeatherLabels[value], "Any weather")}
              />
              <ChipGroup
                label="Time of day"
                options={axisOptions(tagged, query, "moment", scentMoments, (value) => scentMomentLabels[value], "Any time")}
              />
            </nav>

            <div className="mt-14 flex flex-wrap items-end justify-between gap-4 border-b border-dashed border-[color:var(--aura-rule)] pb-5">
              <div>
                <Eyebrow>{active ? `${results.length} ${results.length === 1 ? "scent" : "scents"}` : "Browse by family"}</Eyebrow>
                <h2 id="browse-heading" className="font-display mt-3 text-[clamp(2.6rem,6vw,5.5rem)] leading-[0.85]">
                  {active ? describeScentGuideQuery(query) : "What do you feel like wearing?"}
                </h2>
              </div>
              {active ? (
                <Link
                  href={scentGuideHref(emptyScentGuideQuery)}
                  scroll={false}
                  className="inline-flex min-h-11 items-center font-display text-lg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"
                >
                  Clear all
                </Link>
              ) : null}
            </div>

            {active ? (
              results.length > 0 ? (
                <ul className="aura-product-grid mt-10 grid gap-[var(--aura-gap)] lg:gap-[var(--aura-gap-lg)]">
                  {results.map((product) => (
                    <li key={product.id}>
                      <ProductCard product={product} titleHeadingLevel="h3" />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-10 max-w-xl text-base leading-8 text-[color:rgb(245_228_199_/_72%)]">
                  No tagged scent matches all of these yet. Remove one choice to widen the list.
                </p>
              )
            ) : (
              <ul className="mt-10 grid grid-cols-2 gap-[var(--aura-gap)] sm:grid-cols-3 lg:grid-cols-4 lg:gap-[var(--aura-gap-lg)]">
                {scentFamilies.map((family) => {
                  const details = scentFamilyDetails[family];
                  const count = countScentGuideOption(tagged, query, "family", family);
                  return (
                    <li key={family}>
                      {/* The tiles give way to results, so land on the results heading. */}
                      <Link
                        href={`${scentGuideHref({ ...query, family })}#browse`}
                        prefetch={false}
                        className="group flex h-full min-h-44 flex-col justify-between gap-4 rounded-[var(--aura-radius)] bg-[var(--aura-elevated)] p-4 transition-colors sm:gap-6 sm:p-6 hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"
                      >
                        <span className="flex items-center justify-between gap-4">
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="size-5 shrink-0 sm:size-6 rounded-full border border-current/20" style={{ background: details.swatch }} aria-hidden="true" />
                            <span className="font-display text-2xl leading-none sm:text-3xl">{details.label}</span>
                          </span>
                          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.6} className="hidden size-6 shrink-0 transition-transform group-hover:translate-x-1 min-[360px]:block motion-reduce:transition-none" aria-hidden="true" />
                        </span>
                        <span className="text-xs leading-5 opacity-75 sm:text-sm sm:leading-6">{details.description}</span>
                        <span className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] opacity-70">
                          {count} {count === 1 ? "scent" : "scents"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section id="questions" aria-labelledby="questions-heading" className="scroll-mt-24 border-t border-dashed border-[color:var(--aura-rule)] px-[var(--aura-gutter)] py-24 lg:px-[var(--aura-gutter-lg)] lg:py-32">
          <div className="mx-auto max-w-[94rem]">
            <h2 id="questions-heading" className="font-display text-[clamp(4rem,8vw,8rem)] leading-[0.78]">Quick answers</h2>
            <dl className="mt-12 grid gap-[var(--aura-gap)] lg:grid-cols-3 lg:gap-[var(--aura-gap-lg)]">
              {quickAnswers.map(([question, answer]) => (
                <div key={question} className="relative flex min-h-72 flex-col overflow-hidden rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] p-7">
                  <span className="text-outline pointer-events-none absolute -right-2 -top-6 font-display text-[9rem] leading-none opacity-40" aria-hidden="true">?</span>
                  <dt className="relative max-w-[16ch] font-display text-3xl leading-tight">{question}</dt>
                  <dd className="relative mt-auto pt-8 text-sm leading-7 text-[color:rgb(245_228_199_/_70%)]">{answer}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-12 flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
              <p className="max-w-xl text-sm leading-7 text-[color:rgb(245_228_199_/_68%)]">Heat, humidity and skin change how any perfume wears, so test a sample in your own setting before choosing a full bottle.</p>
              <Button render={<Link href="/faq" />} nativeButton={false} className="aura-cream-action min-h-14 rounded-[var(--aura-radius)] px-7 font-display text-lg">
                Read all answers <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.8} />
              </Button>
            </div>
          </div>
        </section>

        <section aria-label="Guides for Hyderabad and India" className="bg-[var(--aura-ivory)] px-[var(--aura-gutter)] py-20 text-[var(--aura-ink)] lg:px-[var(--aura-gutter-lg)] lg:py-28">
          <div className="mx-auto max-w-[82rem]">
            <DiscoveryGuideLinks
              heading="Guides for Hyderabad and India"
              showFullGuideLink={false}
            />
          </div>
        </section>
      </article>
    </>
  );
}
