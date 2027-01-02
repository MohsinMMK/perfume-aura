import Image from "next/image";
import Link from "next/link";
import { policyLinks } from "@/lib/policy-links";

// The left cell repeats the form column, so its rule runs the height of the page.
const frameClass = "dark bg-background lg:grid lg:grid-cols-[55%_45%]";
const cellClass = "px-4 lg:border-r lg:border-border lg:px-10";

/** Checkout keeps one way out: the wordmark, home. */
export function CheckoutHeader() {
  return (
    <header className={frameClass}>
      <div className={`${cellClass} lg:flex lg:justify-end`}>
        <div className="flex min-h-24 w-full max-w-[35rem] items-center justify-center max-lg:mx-auto lg:min-h-36">
          <Link href="/" prefetch={false} aria-label="Perfume Aura home" className="inline-flex min-h-11 items-center">
            <Image src="/brand/perfume-aura-wordmark.svg" alt="" aria-hidden="true" width={422} height={34} loading="eager" className="h-auto w-52 select-none lg:w-72" />
          </Link>
        </div>
      </div>
    </header>
  );
}

export function CheckoutFooter() {
  return (
    <footer className={frameClass}>
      <div className={`${cellClass} pb-8 pt-4 lg:flex lg:justify-end`}>
        <nav aria-label="Policies" className="flex w-full max-w-[35rem] flex-wrap gap-x-6 max-lg:mx-auto">
          {policyLinks.map(([label, href]) => (
            <Link key={href} href={href} prefetch={false} className="inline-flex min-h-11 min-w-11 items-center text-sm underline underline-offset-4">{label}</Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
