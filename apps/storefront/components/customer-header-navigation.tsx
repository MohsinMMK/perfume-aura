"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { UserCircleIcon } from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import { customerSignInHrefFromPath } from "@/lib/google-one-tap-policy";
import { loadPage } from "@/lib/load-page";
import { NavWaveLabel } from "./nav-wave-label";

const accountMenuLinks = [
  ["/account", "Account overview"],
  ["/account/orders", "Orders"],
  ["/account/delivery", "Delivery addresses"],
  ["/account/settings", "Settings"],
] as const;
const signOutFailure = "You are still signed in. Please try again.";
const accountMenuItemClass =
  "min-h-11 content-center rounded-sm px-3 font-display hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--aura-ivory)]";

export function CustomerHeaderNavigation({
  mobile = false,
  closeMenu,
}: Readonly<{
  mobile?: boolean;
  closeMenu?: () => void;
}>) {
  const pathname = usePathname();
  const signInHref = customerSignInHrefFromPath(pathname);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/customer-auth/get-session", {
      credentials: "same-origin",
      headers: { accept: "application/json" },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const result = await response.json() as { user?: unknown } | null;
      setSignedIn(Boolean(result?.user));
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const closeAccountMenu = () => {
    if (menuRef.current) menuRef.current.open = false;
  };

  // A <details> stays open until its summary is pressed again, and the header
  // outlives navigation, so the menu has to close itself.
  useEffect(() => {
    closeAccountMenu();
    const closeOutside = (event: Event) => {
      const menu = menuRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      const menu = menuRef.current;
      if (event.key !== "Escape" || !menu?.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [pathname]);

  const signOut = async () => {
    setSignOutFailed(false);
    const signedOut = await import("@/lib/customer-auth-client")
      .then(({ signOutCustomer }) => signOutCustomer())
      .then((result) => !result.error, () => false);
    if (!signedOut) {
      setSignOutFailed(true);
      return;
    }
    try {
      const [Sentry, { resetStorefrontPostHog }] = await Promise.all([
        import("@sentry/nextjs"),
        import("@/lib/posthog-client"),
      ]);
      Sentry.setUser(null);
      await resetStorefrontPostHog();
    } catch (error: unknown) {
      console.error(
        "[customer-auth] telemetry identity reset failed after sign-out",
        error,
      );
    }
    loadPage("/");
  };

  if (mobile) {
    if (!signedIn) {
      return <Button render={<Link href={signInHref} prefetch={false} onClick={closeMenu} />} nativeButton={false} variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)] hover:bg-[var(--aura-ink)] hover:text-[var(--aura-ivory)]"><HugeiconsIcon icon={UserCircleIcon} strokeWidth={1.7} /> Sign in</Button>;
    }
    return <div className="col-span-2 grid grid-cols-2 gap-2"><Button render={<Link href="/account" prefetch={false} onClick={closeMenu} />} nativeButton={false} variant="outline" className="col-span-2 min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)]">Account overview</Button><Button render={<Link href="/account/orders" prefetch={false} onClick={closeMenu} />} nativeButton={false} variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)]">Orders</Button><Button render={<Link href="/account/delivery" prefetch={false} onClick={closeMenu} />} nativeButton={false} variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)]">Delivery</Button><Button render={<Link href="/account/settings" prefetch={false} onClick={closeMenu} />} nativeButton={false} variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)]">Settings</Button><Button type="button" variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)]" onClick={signOut}>Sign out</Button>{signOutFailed ? <p role="alert" className="col-span-2 text-sm">{signOutFailure}</p> : null}</div>;
  }

  if (!signedIn) {
    return <Link href={signInHref} prefetch={false} aria-label="Sign in to customer account" className="aura-nav-action inline-flex min-h-20 items-center font-display text-[clamp(1.6rem,2vw,2rem)] tracking-[0.01em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"><NavWaveLabel label="Account" /></Link>;
  }
  return (
    <details ref={menuRef} className="group relative min-h-20">
      <summary aria-label="Customer account menu" className="aura-nav-action inline-flex min-h-20 cursor-pointer list-none items-center font-display text-[clamp(1.6rem,2vw,2rem)] tracking-[0.01em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"><NavWaveLabel label="Account" /></summary>
      <div className="absolute right-0 top-full grid w-56 overflow-hidden rounded-[var(--aura-radius)] border border-[color:rgb(245_228_199_/_55%)] bg-[var(--aura-ink)] p-2 shadow-2xl">
        {accountMenuLinks.map(([href, label]) => (
          <Link key={href} href={href} prefetch={false} onClick={closeAccountMenu} className={accountMenuItemClass}>{label}</Link>
        ))}
        <button type="button" className={`text-left ${accountMenuItemClass}`} onClick={signOut}>Sign out</button>
        {signOutFailed ? <p role="alert" className="px-3 py-2 text-sm">{signOutFailure}</p> : null}
      </div>
    </details>
  );
}
