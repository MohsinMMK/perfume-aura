import { headers } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import { Button } from "@perfume-aura/ui/components/button";
import { AccountPage as AccountFrame } from "@/components/account-page";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Account", robots: noIndexRobots };
export const dynamic = "force-dynamic";

const accountDestinations = [
  {
    href: "/account/orders",
    title: "Orders",
    description: "Track an order, get help or ask for a return.",
  },
  {
    href: "/account/delivery",
    title: "Addresses",
    description: "Add or change where your orders go.",
  },
  {
    href: "/account/settings",
    title: "Settings",
    description: "Change your name, password or sign-in.",
  },
] as const;

export default async function AccountPage() {
  const enabled = isCustomerAuthEnabled();
  const session = enabled
    ? await import("@/lib/customer-auth").then(async ({ createCustomerAuth }) =>
        createCustomerAuth().api.getSession({ headers: await headers() }),
      )
    : null;

  if (session?.user) {
    const firstName = session.user.name.trim().split(/\s+/u)[0];
    return (
      <AccountFrame
        section="/account"
        title={firstName ? `Welcome, ${firstName}` : "Your account"}
        description={<span className="break-all">{session.user.email}</span>}
      >
        <nav aria-label="Customer account" className="mt-10 border-y border-black/20">
          {accountDestinations.map((destination) => (
            <Link
              key={destination.href}
              href={destination.href}
              className="group flex min-h-24 items-center justify-between gap-6 border-b border-black/15 py-5 last:border-b-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ink)]"
            >
              <span>
                <strong className="block text-lg">{destination.title}</strong>
                <span className="mt-1 block text-sm leading-6 text-[var(--aura-text-muted-on-ivory)]">{destination.description}</span>
              </span>
              <span aria-hidden="true" className="text-xl transition-transform duration-200 ease-out group-hover:translate-x-1 motion-reduce:transition-none">→</span>
            </Link>
          ))}
        </nav>
      </AccountFrame>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="max-w-[13ch] text-balance font-display text-5xl leading-[0.92] tracking-[-0.02em] sm:text-6xl">Your Perfume Aura account</h1>
      <p className="mt-6 max-w-2xl text-base leading-7 text-[var(--aura-text-muted-on-ivory)]">
        Sign in to check out, see your orders and save addresses.
      </p>
      {!enabled ? (
        <p className="mt-7 max-w-2xl rounded-[var(--aura-radius)] bg-black/[0.055] px-4 py-3 text-sm leading-6" role="status">
          Accounts are not open yet.
        </p>
      ) : null}
      <div className="mt-8 flex flex-wrap gap-3">
        <Button
          render={<Link href="/account/sign-in" />}
          nativeButton={false}
          className="min-h-12 rounded-[var(--aura-radius)] bg-[var(--aura-ink)] px-8 text-[var(--aura-ivory)] hover:bg-black"
        >
          Sign in
        </Button>
        {enabled ? (
          <Button
            render={<Link href="/account/register" />}
            nativeButton={false}
            variant="outline"
            className="min-h-12 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-8 text-[var(--aura-ink)] hover:bg-black/5"
          >
            Create account
          </Button>
        ) : null}
      </div>
    </div>
  );
}
