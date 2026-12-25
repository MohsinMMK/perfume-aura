"use client";

import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Menu01Icon,
  Cancel01Icon,
  InstagramIcon,
  Search01Icon,
  ShoppingBag01Icon,
  UserCircleIcon,
  WhatsappIcon,
} from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetClose,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@perfume-aura/ui/components/sheet";
import { compactHeaderScrollY } from "@/lib/header-motion";
import { captureStorefrontAction } from "@/lib/posthog-client";
import {
  whatsappContactDisplayNumber,
  whatsappContactUrl,
} from "@/lib/whatsapp-contact";
import { useCart } from "./cart-provider";
import { NavWaveLabel } from "./nav-wave-label";

const navigation = [
  { href: "/shop", label: "Shop", showCurrent: true },
  { href: "/fragrance-guide", label: "Scent guide", showCurrent: true },
  { href: "/about", label: "About", showCurrent: true },
  { href: "/faq", label: "FAQ", showCurrent: true },
] as const;

const CustomerNavigation = dynamic(() =>
  import("./customer-header-navigation").then((module) => module.CustomerHeaderNavigation),
);

export function SiteHeader({ customerAuthEnabled }: Readonly<{ customerAuthEnabled: boolean }>) {
  const { cart, setDrawerOpen } = useCart();
  const pathname = usePathname();
  const isHome = pathname === "/";
  const isFocusedAccountRoute =
    pathname === "/account/sign-in" ||
    pathname === "/account/register" ||
    pathname === "/account/recover";
  const [scrolledPastHero, setScrolledPastHero] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const desktopNavigationRef = useRef<HTMLElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreCompactControlFocusRef = useRef(false);
  const compact = !isHome || scrolledPastHero;

  useEffect(() => {
    if (!isHome) return;
    let updateFrame: number | null = null;
    const update = () => {
      updateFrame = null;
      const nextScrolledPastHero =
        window.scrollY > compactHeaderScrollY(window.innerWidth);
      if (
        nextScrolledPastHero &&
        document.activeElement instanceof Node &&
        desktopNavigationRef.current?.contains(document.activeElement)
      ) {
        restoreCompactControlFocusRef.current = true;
      }
      setScrolledPastHero(nextScrolledPastHero);
    };
    const scheduleUpdate = () => {
      if (updateFrame !== null) return;
      updateFrame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      if (updateFrame !== null) window.cancelAnimationFrame(updateFrame);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [isHome]);

  useLayoutEffect(() => {
    if (!compact || !restoreCompactControlFocusRef.current) return;
    restoreCompactControlFocusRef.current = false;
    menuTriggerRef.current?.focus({ preventScroll: true });
  }, [compact]);

  return (
    <header
      data-site-header
      data-compact={compact ? "true" : "false"}
      className="pointer-events-none fixed inset-x-0 top-0 z-50 text-[var(--aura-ivory)]"
    >
      <div className="flex h-[5.5rem] items-start justify-between px-[var(--aura-gutter)] pt-[var(--aura-gutter)] lg:px-[var(--aura-gutter-lg)]">
        {isHome ? (
          <Link
            href="/"
            aria-label="Perfume Aura home"
            aria-current="page"
            data-header-logo
            className="aura-header-logo aura-header-logo-enter pointer-events-auto relative block h-12 w-[7.75rem] sm:w-40 lg:w-[12.25rem]"
          >
            <Image
              src="/brand/perfume-aura-icon.svg"
              alt=""
              aria-hidden="true"
              width={271}
              height={386}
              preload
              data-header-logo-icon
              className="aura-header-logo__icon absolute left-[0.95rem] top-0 h-auto w-[3.4rem] select-none sm:left-5 sm:w-[4.5rem] lg:left-[1.65rem] lg:w-24"
            />
            <Image
              src="/brand/perfume-aura-wordmark.svg"
              alt=""
              aria-hidden="true"
              width={422}
              height={34}
              preload
              data-header-logo-wordmark
              className="aura-header-logo__wordmark absolute left-0 top-0 h-auto w-[7.75rem] select-none sm:w-40 lg:w-[12.25rem]"
            />
          </Link>
        ) : (
          <Link
            href="/"
            aria-label="Perfume Aura home"
            className="pointer-events-auto inline-flex h-12 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"
          >
            <Image
              src="/brand/perfume-aura-wordmark.svg"
              alt="Perfume Aura"
              width={422}
              height={34}
              className="h-auto w-[7.75rem] select-none sm:w-40 lg:w-[12.25rem]"
              priority
            />
          </Link>
        )}

        <div className="pointer-events-none relative flex items-start justify-end">
          <nav
            ref={desktopNavigationRef}
            aria-label="Primary navigation"
            aria-hidden={compact ? true : undefined}
            inert={compact}
            className={`-mr-[var(--aura-gutter)] -mt-[var(--aura-gutter)] hidden min-h-20 w-[min(66vw,58rem)] items-center justify-end gap-7 bg-[var(--aura-ink)]/82 pl-8 pr-2 backdrop-blur-sm transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none lg:-mr-[var(--aura-gutter-lg)] lg:flex xl:gap-10 2xl:gap-14 ${compact ? "pointer-events-none -translate-y-5 opacity-0" : "pointer-events-auto translate-y-0 opacity-100"}`}
          >
            {navigation.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                prefetch={item.href === "/shop" ? null : false}
                aria-label={item.label}
                aria-current={item.showCurrent && (pathname === item.href || pathname.startsWith(`${item.href}/`)) ? "page" : undefined}
                className="aura-nav-action font-display inline-flex min-h-20 min-w-11 items-center justify-center border-b border-transparent text-[clamp(1.6rem,2vw,2rem)] tracking-[0.01em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)] aria-[current=page]:border-[var(--aura-ivory)]"
              >
                <NavWaveLabel label={item.label} />
              </Link>
            ))}
            <button
              type="button"
              className="aura-nav-action inline-flex min-h-20 items-center font-display text-[clamp(1.6rem,2vw,2rem)] tracking-[0.01em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]"
              aria-label={`Open cart with ${cart?.quantity ?? 0} items`}
              onClick={() => setDrawerOpen(true)}
            >
              <NavWaveLabel label={`Cart(${cart?.quantity ?? 0})`} />
            </button>
            {customerAuthEnabled ? <CustomerNavigation /> : <Link href="/account" prefetch={false} aria-label="Customer account" aria-current={pathname.startsWith("/account") ? "page" : undefined} className="aura-nav-action inline-flex min-h-20 items-center border-b border-transparent font-display text-[clamp(1.6rem,2vw,2rem)] tracking-[0.01em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)] aria-[current=page]:border-[var(--aura-ivory)]"><NavWaveLabel label="Account" /></Link>}
          </nav>

          <div
            data-compact-controls
            className={`pointer-events-auto flex items-center gap-1.5 lg:absolute lg:right-0 lg:top-0 ${compact ? "aura-compact-controls-enter lg:flex" : "lg:hidden"}`}
          >
            <Button
              render={<Link href="/shop" />}
              nativeButton={false}
              aria-label={isFocusedAccountRoute ? "Back to the Perfume Aura shop" : undefined}
              className={`aura-cream-action min-h-12 rounded-[var(--aura-radius)] px-5 font-display text-base transition-colors sm:px-7 ${isFocusedAccountRoute ? "" : "max-[359px]:hidden"}`}
            >
              {isFocusedAccountRoute ? "Back to shop" : "Get scent"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className={`relative min-h-12 min-w-12 rounded-[var(--aura-radius)] border-[color:rgb(245_228_199_/_55%)] bg-[var(--aura-ink)]/90 text-[var(--aura-ivory)] hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)] ${isFocusedAccountRoute ? "hidden" : ""}`}
              aria-label={`Open cart with ${cart?.quantity ?? 0} items`}
              onClick={() => setDrawerOpen(true)}
            >
              <HugeiconsIcon icon={ShoppingBag01Icon} strokeWidth={1.7} />
              {(cart?.quantity ?? 0) > 0 ? (
                <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-[var(--aura-orange)] text-[0.62rem] font-bold text-[var(--aura-ink)]">
                  {cart?.quantity}
                </span>
              ) : null}
            </Button>

            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger
              render={
                <Button
                  ref={menuTriggerRef}
                  variant="outline"
                  size="icon-lg"
                  className={`min-h-12 min-w-12 rounded-[var(--aura-radius)] border-[color:rgb(245_228_199_/_55%)] bg-[var(--aura-ink)]/90 text-[var(--aura-ivory)] hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)] ${isFocusedAccountRoute ? "hidden" : compact ? "inline-flex" : "flex lg:hidden"}`}
                  aria-label="Open navigation menu"
                />
              }
            >
              <HugeiconsIcon icon={Menu01Icon} strokeWidth={1.7} />
            </SheetTrigger>
            <SheetContent side="right" showCloseButton={false} className="data-[side=right]:inset-y-[5px] data-[side=right]:h-auto data-[side=right]:w-[calc(100%_-_10px)] rounded-[var(--aura-radius)] border-0 bg-[var(--aura-ivory)] text-[var(--aura-ink)] data-[side=right]:sm:max-w-[38.75rem]">
              <SheetClose
                render={
                  <Button
                    variant="outline"
                    size="icon-lg"
                    className="absolute right-4 top-4 z-10 min-h-12 min-w-12 rounded-full border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)] hover:bg-[var(--aura-ink)] hover:text-[var(--aura-ivory)]"
                    aria-label="Close navigation menu"
                  />
                }
              >
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.7} />
              </SheetClose>
              <SheetHeader className="border-b border-dashed border-[color:rgb(16_11_6_/_25%)] p-6 pr-20">
                <SheetTitle className="font-display text-5xl text-[var(--aura-ink)]">Perfume Aura</SheetTitle>
                <SheetDescription className="text-[color:rgb(16_11_6_/_62%)]">Composed for presence.</SheetDescription>
              </SheetHeader>
              <nav aria-label="Menu navigation" className="grid px-6 py-4">
                {navigation.map((item, index) => (
                  <Link
                    key={item.label}
                    href={item.href}
                    prefetch={false}
                    aria-current={item.showCurrent && (pathname === item.href || pathname.startsWith(`${item.href}/`)) ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-16 items-center justify-between border-b border-dashed border-[color:rgb(16_11_6_/_22%)] font-display text-3xl transition-[padding] hover:pl-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)] aria-[current=page]:pl-2"
                  >
                    {item.label}
                    <span className="text-xs text-[var(--aura-text-muted-on-ivory)]">0{index + 1}</span>
                  </Link>
                ))}
                <div className="mt-8 grid grid-cols-2 gap-2">
                  <Button render={<Link href="/search" prefetch={false} onClick={() => setMenuOpen(false)} />} nativeButton={false} variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)] hover:bg-[var(--aura-ink)] hover:text-[var(--aura-ivory)]">
                    <HugeiconsIcon icon={Search01Icon} strokeWidth={1.7} /> Search
                  </Button>
                  {customerAuthEnabled ? <CustomerNavigation mobile closeMenu={() => setMenuOpen(false)} /> : <Button render={<Link href="/account" prefetch={false} onClick={() => setMenuOpen(false)} />} nativeButton={false} variant="outline" className="min-h-12 rounded-[var(--aura-radius)] border-[color:rgb(16_11_6_/_35%)] bg-transparent text-[var(--aura-ink)] hover:bg-[var(--aura-ink)] hover:text-[var(--aura-ivory)]"><HugeiconsIcon icon={UserCircleIcon} strokeWidth={1.7} /> Account</Button>}
                </div>
                <div className="mt-4 border-t border-dashed border-[color:rgb(16_11_6_/_22%)] pt-4">
                  <a
                    href="https://www.instagram.com/perfume.aura.hyd/"
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open Perfume Aura on Instagram"
                    onClick={() => {
                      captureStorefrontAction("mobile_menu", "open_instagram");
                      setMenuOpen(false);
                    }}
                    className="group flex min-h-12 items-center justify-between rounded-[var(--aura-radius)] px-3 text-sm font-semibold transition-colors hover:bg-[var(--aura-ink)] hover:text-[var(--aura-ivory)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)]"
                  >
                    <span className="flex items-center gap-3">
                      <HugeiconsIcon icon={InstagramIcon} strokeWidth={1.7} />
                      Instagram
                    </span>
                    <span className="text-xs font-medium text-[var(--aura-text-muted-on-ivory)] transition-colors group-hover:text-[var(--aura-ivory)] group-focus-visible:text-[var(--aura-ink)]">
                      @perfume.aura.hyd
                    </span>
                  </a>
                  <a
                    href={whatsappContactUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open WhatsApp chat with Perfume Aura at ${whatsappContactDisplayNumber}`}
                    onClick={() => {
                      captureStorefrontAction("mobile_menu", "open_whatsapp");
                      setMenuOpen(false);
                    }}
                    className="group flex min-h-12 items-center justify-between rounded-[var(--aura-radius)] px-3 text-sm font-semibold transition-colors hover:bg-[var(--aura-ink)] hover:text-[var(--aura-ivory)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)]"
                  >
                    <span className="flex items-center gap-3">
                      <HugeiconsIcon icon={WhatsappIcon} strokeWidth={1.7} />
                      WhatsApp
                    </span>
                    <span className="text-xs font-medium text-[var(--aura-text-muted-on-ivory)] transition-colors group-hover:text-[var(--aura-ivory)] group-focus-visible:text-[var(--aura-ink)]">
                      {whatsappContactDisplayNumber}
                    </span>
                  </a>
                </div>
              </nav>
            </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>
    </header>
  );
}
