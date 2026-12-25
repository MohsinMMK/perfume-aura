import type { Metadata } from "next";
import { CartPageContent } from "@/components/cart-page-content";
import { HeaderBand } from "@/components/header-band";
import { pageTitleClass } from "@/components/link-styles";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Cart", robots: noIndexRobots };

export default function CartPage() {
  return (
    <section className="dark min-h-[70svh] bg-background px-5 pb-20 pt-28 sm:px-8 lg:px-12 lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-6xl">
        <h1 className={`mb-8 ${pageTitleClass}`}>Cart</h1>
        <CartPageContent />
      </div>
    </section>
  );
}
