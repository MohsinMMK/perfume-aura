import type { Metadata } from "next";
import { CartPageContent } from "@/components/cart-page-content";
import { HeaderBand } from "@/components/header-band";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Cart", robots: noIndexRobots };

export default function CartPage() {
  return (
    <section className="min-h-[70svh] bg-[var(--aura-ivory)] px-[var(--aura-gutter)] pb-20 pt-28 text-[var(--aura-ink)] lg:px-[var(--aura-gutter-lg)] lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-[94rem]">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Your selection</p>
        <h1 className="font-display mt-3 mb-10 text-8xl sm:text-[11rem]">Cart</h1>
        <CartPageContent />
      </div>
    </section>
  );
}
