"use client";

import Image from "next/image";
import Link from "next/link";
import {
  type CSSProperties,
  type TouchEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
} from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import { cn } from "@perfume-aura/ui/lib/utils";
import { afterOpeningIntro, isOpeningIntroPlaying } from "@/lib/opening-intro";

type HeroProduct = Readonly<{
  slug: string;
  name: string;
  image: string;
  imageAlt: string;
  floating?: boolean;
  floatingScaleClassName?: string;
  href?: string;
  ctaLabel?: string;
}>;

const fallbackProduct: HeroProduct = {
  slug: "",
  name: "Inspired Series",
  image: "/images/perfume-aura-100ml-floating-clean.webp",
  imageAlt:
    "Perfume Aura Inspired Series matte black 100 ml bottle with gold details",
  floating: true,
};

const signatureSeriesProduct: HeroProduct = {
  slug: "",
  name: "Signature Series",
  image: "/images/signature-series-100ml-floating-dark-stage.webp",
  imageAlt:
    "Perfume Aura Signature Series clear glass 100 ml bottle with gold details",
  floating: true,
  floatingScaleClassName:
    "rotate-[5deg] scale-[1.02] sm:scale-[1.12] lg:scale-[1.2]",
  href: "/shop?collection=signature",
  ctaLabel: "Explore Signature Series",
};

const fallbackSlides: readonly HeroProduct[] = [
  fallbackProduct,
  signatureSeriesProduct,
];

const heroSwipeThreshold = 48;

const heroHeadingWords = ["The", "scent", "that", "leaves", "an", "aura"] as const;

function AnimatedHeroHeading() {
  return (
    <span
      aria-hidden="true"
      className="aura-hero-motion aura-hero-motion--aura-echo"
    >
      {heroHeadingWords.map((word, wordIndex) => (
        <span
          key={word}
          aria-hidden="true"
          className={cn(
            "aura-hero-motion__word",
            word === "aura" ? "font-display" : "text-outline",
          )}
          style={{
            "--aura-hero-word-index": wordIndex,
          } as CSSProperties}
        >
          {word}
          {wordIndex < heroHeadingWords.length - 1 ? "\u00a0" : ""}
        </span>
      ))}
    </span>
  );
}

export function HomeHero() {
  const slides = fallbackSlides;
  const [activeIndex, setActiveIndex] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shownIndexRef = useRef(0);
  const slideDirectionRef = useRef<-1 | 1>(1);
  const gsapRef = useRef<typeof import("gsap").default | null>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<Readonly<{ x: number; y: number }> | null>(null);
  const activeProduct = slides[activeIndex] ?? fallbackProduct;
  const canRotate = slides.length > 1;
  const activeHref =
    activeProduct.href ??
    (activeProduct.slug
      ? `/products/${activeProduct.slug}`
      : "/shop?collection=inspired");
  const activeCtaLabel =
    activeProduct.ctaLabel ??
    (activeProduct.slug ? "View scent" : "Choose your scent");

  useEffect(() => {
    const section = sectionRef.current;
    const media = mediaRef.current;
    const controls = controlsRef.current;
    const cta = ctaRef.current;
    // React clears ref slots before this cleanup runs, so the nodes whose
    // slide tweens must stop are copied now.
    const slideTargets = [...slideRefs.current, nameRef.current].filter(
      (target): target is HTMLElement => target !== null,
    );
    if (!section || !media || !cta) return;
    let active = true;
    let cleanup = () => {};

    void import("gsap").then(
      ({ default: gsap }) => {
        if (!active) return;
        gsapRef.current = gsap;
        const motionMedia = gsap.matchMedia(section);

        motionMedia.add("(prefers-reduced-motion: no-preference)", () => {
          // The start pose is set now, under the opening, so the hero never
          // shows its final pose and then snaps back. After the opening hands
          // over, the bottle rises out of the zoom-through.
          const timeline = gsap.timeline({
            paused: true,
            defaults: { ease: "power4.out" },
          });
          // Out of the opening, the heading words lead (their CSS entrance
          // starts on the same hand-over), then the bottle pops in and the
          // controls follow, so the hero builds in order.
          if (isOpeningIntroPlaying()) {
            timeline
              .from(media, { autoAlpha: 0, y: 48, scale: 0.55, duration: 0.9, ease: "back.out(1.5)" }, 0.85)
              .from(cta, { autoAlpha: 0, y: 20, duration: 0.5 }, 1.3);
            if (controls) {
              timeline.from(controls, { autoAlpha: 0, scale: 0.6, duration: 0.5, ease: "back.out(1.7)" }, 1.2);
            }
          } else {
            timeline.from(media, { y: 28, scale: 0.94, duration: 0.82 }, 0.18);
            if (controls) {
              timeline.from(controls, { scale: 0.86, duration: 0.42 }, 0.48);
            }
            timeline.from(cta, { y: 20, duration: 0.46 }, 0.56);
          }
          return afterOpeningIntro(() => timeline.play());
        });

        cleanup = () => motionMedia.revert();
      },
      // Without the motion library the page stays still and works as usual.
      () => undefined,
    );

    return () => {
      active = false;
      cleanup();
      gsapRef.current?.killTweensOf(slideTargets);
    };
  }, []);

  // Each change slides the new bottle in from the side of the arrow (or
  // swipe) that asked for it while the old one leaves the other way. It runs
  // before paint, so the old bottle never blinks out first. The breathing
  // lives on a wrapper around every slide, so a change, a hover or a scroll
  // never interrupts it.
  useLayoutEffect(() => {
    const previousIndex = shownIndexRef.current;
    shownIndexRef.current = activeIndex;
    const gsap = gsapRef.current;
    const name = nameRef.current;
    const incoming = slideRefs.current[activeIndex];
    const outgoing = slideRefs.current[previousIndex];
    if (!gsap || !name || !incoming || previousIndex === activeIndex) return;

    const slides = slideRefs.current.filter(
      (slide): slide is HTMLDivElement => slide !== null,
    );
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.killTweensOf(slides);
      gsap.set(slides, { clearProps: "opacity,visibility,transform" });
      return;
    }

    const direction = slideDirectionRef.current;
    gsap.set(
      slides.filter((slide) => slide !== incoming && slide !== outgoing),
      { autoAlpha: 0, xPercent: 0, overwrite: true },
    );
    if (outgoing) {
      // The class change has already hidden it, so it leaves from wherever
      // it was, including halfway through an earlier slide.
      gsap.fromTo(
        outgoing,
        {
          autoAlpha: Number(outgoing.style.opacity || 1),
          xPercent: Number(gsap.getProperty(outgoing, "xPercent")),
        },
        {
          xPercent: direction * -70,
          autoAlpha: 0,
          duration: 0.6,
          ease: "power3.in",
          overwrite: true,
        },
      );
    }
    gsap.fromTo(
      incoming,
      { xPercent: direction * 70, autoAlpha: 0 },
      {
        xPercent: 0,
        autoAlpha: 1,
        duration: 0.85,
        ease: "power3.out",
        delay: 0.12,
        overwrite: true,
      },
    );
    gsap.fromTo(name, { y: 12 }, { y: 0, duration: 0.38, ease: "power4.out" });
  }, [activeIndex]);

  function rotate(direction: -1 | 1) {
    slideDirectionRef.current = direction;
    setActiveIndex((currentIndex) =>
      (currentIndex + direction + slides.length) % slides.length,
    );
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (!canRotate) return;
    const touch = event.touches.item(0);
    if (!touch) return;

    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const touchStart = touchStartRef.current;
    touchStartRef.current = null;
    if (!touchStart || !canRotate) return;

    const touch = event.changedTouches.item(0);
    if (!touch) return;

    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;
    if (
      Math.abs(deltaX) < heroSwipeThreshold ||
      Math.abs(deltaX) <= Math.abs(deltaY)
    ) {
      return;
    }

    rotate(deltaX < 0 ? 1 : -1);
  }

  function handleTouchCancel() {
    touchStartRef.current = null;
  }

  return (
    <section ref={sectionRef} className="aura-hero relative min-h-[100svh] overflow-hidden bg-[var(--aura-ink)] text-[var(--aura-ivory)]">
      <div
        className="aura-hero__glow pointer-events-none absolute left-1/2 -translate-x-1/2"
        aria-hidden="true"
      />
      <div className="relative mx-auto grid min-h-[100svh] max-w-[100rem] grid-rows-[auto_1fr] px-[var(--aura-gutter)] pb-[var(--aura-gutter)] pt-28 lg:px-[var(--aura-gutter-lg)] lg:pb-8 lg:pt-20">
        <div className="relative z-20 mx-auto max-w-[72rem] pb-8 text-center">
          <h1
            aria-label={heroHeadingWords.join(" ")}
            className="font-display relative mx-auto max-w-[12ch] text-[clamp(3.25rem,6.9444vw,8.3333rem)] leading-[0.88] tracking-[-0.02em] text-balance lg:top-14 lg:leading-[0.84]"
          >
            <AnimatedHeroHeading />
          </h1>
        </div>

        <div className="relative mt-8 grid min-h-[27rem] min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] sm:min-h-[34rem] lg:min-h-0">
          <div className="relative z-20 flex min-h-10 items-center gap-3" aria-live="polite">
            <span className="hidden pl-2 text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-[color:rgb(245_228_199_/_60%)] sm:block">
              Product no. 0{activeIndex + 1}
            </span>
            <span className="h-px flex-1 border-t border-dashed border-white/20" />
            <span ref={nameRef} data-testid="hero-scent-name" className="shrink-0 px-3 text-center font-display text-lg tracking-[0.04em] text-[var(--aura-ivory)] sm:pl-4 sm:pr-2">
              {activeProduct.name}
            </span>
            <span aria-hidden="true" className="h-px flex-1 border-t border-dashed border-white/20 sm:hidden" />
          </div>

          <div
            ref={mediaRef}
            data-testid="hero-product-media"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
            className={`relative mx-auto min-h-0 w-full max-w-[47rem] [touch-action:pan-y_pinch-zoom] ${activeProduct.floating ? "overflow-visible" : "overflow-hidden"}`}
          >
            <div className={cn("absolute inset-0", activeProduct.floating && "aura-hero-bottle-breathe")}>
              {slides.map((product, index) => (
                <div
                  key={product.image}
                  ref={(slide) => {
                    slideRefs.current[index] = slide;
                  }}
                  aria-hidden={index === activeIndex ? undefined : true}
                  className={cn(
                    "absolute inset-0",
                    index !== activeIndex && "invisible opacity-0",
                  )}
                >
                  <Image
                    src={product.image}
                    alt={product.imageAlt}
                    fill
                    preload={index === 0}
                    fetchPriority={index === 0 ? "high" : "auto"}
                    sizes="(max-width: 768px) 100vw, 46rem"
                    className={cn(
                      "z-10 object-contain object-center",
                      product.floating &&
                        "drop-shadow-[0_1.4rem_1.2rem_rgba(0,0,0,.34)]",
                      product.floating &&
                        (product.floatingScaleClassName ??
                          "scale-[.82] sm:scale-[.86] lg:scale-[.9]"),
                    )}
                  />
                </div>
              ))}
            </div>
            {activeProduct.floating ? null : (
              <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(16,11,6,.1)_0%,transparent_18%,transparent_70%,rgba(16,11,6,.78)_100%)]" />
            )}
          </div>

          {canRotate ? (
            <div ref={controlsRef} className="absolute inset-x-2 top-[58%] z-30 flex -translate-y-1/2 justify-between sm:inset-x-8 lg:inset-x-14 lg:top-[52%]">
              <button
                type="button"
                className="aura-cream-action grid min-h-14 min-w-14 place-items-center rounded-full transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)] lg:min-h-20 lg:min-w-20"
                aria-label="Show previous featured scent"
                onClick={() => rotate(-1)}
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="aura-cream-action grid min-h-14 min-w-14 place-items-center rounded-full transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)] lg:min-h-20 lg:min-w-20"
                aria-label="Show next featured scent"
                onClick={() => rotate(1)}
              >
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.8} />
              </button>
            </div>
          ) : null}

          <div ref={ctaRef} className="relative z-30 flex justify-center px-1 py-3 before:absolute before:inset-x-0 before:top-1/2 before:border-t before:border-dashed before:border-white/20 lg:py-5">
            <Button
              render={<Link href={activeHref} />}
              data-floating-action-avoid
              nativeButton={false}
              size="lg"
              aria-label={
                // The accessible name starts with the visible text for voice control.
                activeCtaLabel.includes(activeProduct.name)
                  ? activeCtaLabel
                  : `${activeCtaLabel}: ${activeProduct.name}`
              }
              className="aura-cream-action relative z-10 min-h-16 w-full max-w-xs rounded-[var(--aura-radius)] px-8 font-display text-xl tracking-[0.02em] transition-colors"
            >
              {activeCtaLabel}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
