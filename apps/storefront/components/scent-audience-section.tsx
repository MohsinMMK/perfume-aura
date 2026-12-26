import type { StorefrontProduct } from "@/lib/catalog";
import { groupProductsByScentAudience, scentAudienceRows } from "@/lib/scent-audience";
import { ProductCard } from "./server-product-card";
import { ScentAudienceRail } from "./scent-audience-rail";

// Three single rows (Men, Women, Unisex), each a horizontal rail holding every
// classified scent for that wearer. It follows the homepage's featured scents,
// whose bottom padding already provides the top spacing.
export function ScentAudienceSection({
  products,
  id = "wearers",
}: Readonly<{
  products: readonly StorefrontProduct[];
  id?: string;
}>) {
  const groups = groupProductsByScentAudience(products);

  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-24 overflow-hidden bg-[var(--aura-ink)] pb-24 text-[var(--aura-ivory)] lg:pb-32"
    >
      <div className="mx-auto max-w-[94rem] px-[var(--aura-gutter)] lg:px-[var(--aura-gutter-lg)]">
        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--aura-brass)]">Shop by wearer</p>
            <h2 id={`${id}-heading`} data-motion-copy className="font-display mt-4 text-[clamp(3.6rem,8vw,8rem)] leading-[0.78]">
              Men, women, <span className="text-outline">unisex</span>
            </h2>
          </div>
          <div className="flex flex-col gap-6">
            <p className="max-w-xl text-base leading-8 text-[color:rgb(245_228_199_/_74%)]">
              Grouped by how each original reference is presented. Scent has no rules: wear whatever you enjoy.
            </p>
            <nav aria-label="Wearer rows">
              <ul className="flex flex-wrap gap-2">
                {scentAudienceRows.map((row) => (
                  <li key={row.audience}>
                    <a
                      href={`#${id}-${row.audience}`}
                      className="flex min-h-12 items-center gap-3 rounded-full border border-dashed border-[color:var(--aura-rule)] px-5 font-display text-lg transition-colors hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"
                    >
                      {row.title}
                      <span className="text-xs tabular-nums tracking-[0.14em] opacity-60" aria-hidden="true">{groups[row.audience].length}</span>
                      <span className="sr-only">, {groups[row.audience].length} scents</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>

        <div className="mt-16 flex flex-col gap-20 lg:mt-20 lg:gap-24">
          {scentAudienceRows.map((row, rowIndex) => {
            const rowProducts = groups[row.audience];
            const rowId = `${id}-${row.audience}`;
            const nextRow = scentAudienceRows[rowIndex + 1];
            const skipTarget = nextRow ? `#${id}-${nextRow.audience}` : `#${id}-end`;
            return (
              <section key={row.audience} id={rowId} aria-labelledby={`${rowId}-heading`} className="scroll-mt-24">
                <ScentAudienceRail
                  id={`${rowId}-track`}
                  label={row.label}
                  header={
                    <>
                      <p className="flex items-center gap-3 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-[var(--aura-text-muted-on-ink)]">
                        <span className="size-3 rounded-full" style={{ background: row.accent }} aria-hidden="true" />
                        {rowProducts.length} scents
                      </p>
                      <h3 id={`${rowId}-heading`} className="font-display mt-3 text-[clamp(2.8rem,5vw,4.5rem)] leading-[0.85]">
                        {row.title}
                      </h3>
                      <p className="mt-3 max-w-md text-sm leading-6 text-[color:rgb(245_228_199_/_68%)]">{row.description}</p>
                      <a
                        href={skipTarget}
                        className="sr-only focus-visible:not-sr-only focus-visible:mt-4 focus-visible:inline-flex focus-visible:min-h-11 focus-visible:items-center focus-visible:rounded-[var(--aura-radius)] focus-visible:bg-[var(--aura-ivory)] focus-visible:px-4 focus-visible:text-sm focus-visible:text-[var(--aura-ink)]"
                      >
                        {nextRow ? `Skip to ${nextRow.title}` : "Skip past these rows"}
                      </a>
                    </>
                  }
                >
                  {rowProducts.map((product) => (
                    <li
                      key={product.id}
                      className="w-[46%] shrink-0 snap-start sm:w-[calc((100%-2*var(--aura-gap))/3)] lg:w-[calc((100%-3*var(--aura-gap-lg))/4)]"
                    >
                      <ProductCard product={product} titleHeadingLevel="h4" />
                    </li>
                  ))}
                </ScentAudienceRail>
              </section>
            );
          })}
        </div>
        <span id={`${id}-end`} tabIndex={-1} className="block" />
      </div>
    </section>
  );
}
