import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const readStorefront = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

describe("storefront motion contract", () => {
  it("plays a skippable once-per-session homepage opening without hiding content from no-JS visitors", async () => {
    const [shell, globals, layout, home, intro, introPolicy, hero] = await Promise.all([
      readStorefront("../components/storefront-shell.tsx"),
      readStorefront("../app/globals.css"),
      readStorefront("../app/layout.tsx"),
      readStorefront("../app/page.tsx"),
      readStorefront("../components/opening-intro.tsx"),
      readStorefront("./opening-intro.ts"),
      readStorefront("../components/home-hero.tsx"),
    ]);

    assert.doesNotMatch(shell, /OpeningIntro/);
    assert.match(home, /<OpeningIntro \/>[\s\S]*<HomeHero \/>/u);
    assert.match(globals, /\.aura-intro \{\s*display: none;\s*\}/u);
    assert.match(globals, /\.aura-intro\[data-state="play"\] \{[\s\S]*animation: aura-intro-failsafe 300ms ease-out 5s forwards;/u);
    // The exit needs its own failsafe name, or the play timer resumes and
    // cuts the dissolve short.
    assert.match(globals, /\.aura-intro\[data-state="exit"\] \{[^}]*animation: aura-intro-exit-failsafe 300ms ease-out 1\.6s forwards;/u);
    assert.match(intro, /const release = \(\) => \{[\s\S]*?if \(root\.dataset\.state !== "play"\) \{[\s\S]*?stopMotion\(\);/u);
    assert.match(globals, /body:has\(\.aura-intro\[data-state="play"\]\)[\s\S]*animation-play-state: paused;/u);
    assert.match(introPolicy, /prefers-reduced-motion: reduce/u);
    assert.match(introPolicy, /sessionStorage\.getItem/u);
    assert.match(introPolicy, /setAttribute\("data-state","play"\)/u);
    assert.match(intro, /aria-hidden="true"/u);
    assert.match(intro, /suppressHydrationWarning/u);
    assert.match(intro, /\["pointerdown", "keydown", "wheel", "touchstart"\]/u);
    assert.match(intro, /dangerouslySetInnerHTML=\{\{ __html: openingIntroGateScript \}\}/u);
    assert.match(hero, /afterOpeningIntro\(/u);
    assert.match(globals, /html\s*\{[\s\S]*scroll-behavior:\s*auto;/);
    assert.match(layout, /data-scroll-behavior="auto"/);
    assert.doesNotMatch(globals, /scroll-behavior:\s*smooth/);
  });

  it("keeps the effects that stall iPhone Safari off the page", async () => {
    const [hero, card, stickyBar, globals, intro, introPolicy, continuous] = await Promise.all([
      readStorefront("../components/home-hero.tsx"),
      readStorefront("../components/product-card.tsx"),
      readStorefront("../components/add-to-cart.tsx"),
      readStorefront("../app/globals.css"),
      readStorefront("../components/opening-intro.tsx"),
      readStorefront("./opening-intro.ts"),
      readStorefront("./continuous-motion.ts"),
    ]);

    // The hero glow is a gradient: as a live blur Safari redrew it on every frame.
    assert.match(hero, /aura-hero__glow/u);
    assert.doesNotMatch(hero, /\bblur-(?:\[|sm|md|lg|xl|\dxl)/u);
    assert.match(globals, /\.aura-hero__glow \{[^}]*radial-gradient\(/u);
    assert.doesNotMatch(globals, /\.aura-hero__glow \{[^}]*filter:/u);

    // Long lists: no per-card blur or 3D layer, and far-off cards are skipped.
    assert.doesNotMatch(card, /backdrop-blur/u);
    assert.doesNotMatch(stickyBar, /backdrop-blur/u);
    assert.doesNotMatch(globals, /\.product-card-collection-image \{[^}]*translate3d/u);
    assert.match(globals, /\.product-card-stage \{[^}]*content-visibility: auto;/u);

    // A slow connection sees the page, not a covered screen.
    assert.match(introPolicy, /const openingIntroStartDeadlineMs = 1200;/u);
    assert.match(introPolicy, /hasAttribute\("data-moving"\)/u);
    assert.match(intro, /root\.dataset\.moving = "true";/u);
    assert.match(continuous, /new IntersectionObserver\(/u);
  });

  it("smooths wheel input only, through the official Lenis and ScrollTrigger wiring", async () => {
    const [smooth, smoothPolicy, shell, motion] = await Promise.all([
      readStorefront("../components/smooth-scroll.tsx"),
      readStorefront("./smooth-scroll.ts"),
      readStorefront("../components/storefront-shell.tsx"),
      readStorefront("../components/storefront-motion.tsx"),
    ]);

    assert.match(shell, /<SmoothScroll \/>/u);
    assert.match(
      smoothPolicy,
      /\(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\)/u,
    );
    assert.match(smoothPolicy, /\[role="dialog"\]/u);
    assert.match(smooth, /syncTouch: false/u);
    assert.match(smooth, /lenis\.on\("scroll", ScrollTrigger\.update\)/u);
    assert.match(smooth, /lenis\.raf\(time \* 1000\)/u);
    assert.match(smooth, /gsap\.ticker\.lagSmoothing\(0\)/u);
    assert.match(smooth, /isPageScrollLocked\(document\.documentElement, document\.body\)/u);
    assert.match(smooth, /lenis\.destroy\(\)/u);
    assert.match(motion, /jumpWindowScroll\(0, 0\)/u);
    assert.doesNotMatch(motion, /window\.scrollTo\(/u);
  });

  it("owns reduced-motion, the card stack and the arc wheel through live matchMedia", async () => {
    const [motion, shell, hero, about, home, reviews, globals] = await Promise.all([
      readStorefront("../components/storefront-motion.tsx"),
      readStorefront("../components/storefront-shell.tsx"),
      readStorefront("../components/home-hero.tsx"),
      readStorefront("../app/about/page.tsx"),
      readStorefront("../app/page.tsx"),
      readStorefront("../components/home-reviews.tsx"),
      readStorefront("../app/globals.css"),
    ]);

    assert.match(motion, /gsap\.matchMedia\(/);
    assert.match(motion, /allowMotion:\s*"\(prefers-reduced-motion: no-preference\)"/);
    assert.match(motion, /reduceMotion:\s*"\(prefers-reduced-motion: reduce\)"/);
    assert.match(motion, /isMobile:\s*"\(max-width: 639px\)"/);
    assert.match(motion, /isDesktop:\s*"\(min-width: 1024px\)"/);
    assert.match(motion, /motionMedia\.revert\(/);
    assert.match(
      motion,
      /const mobileProductCardQuery = "\(max-width: 639px\)";/u,
    );
    assert.match(
      motion,
      /const reducedMotionMedia = window\.matchMedia\([\s\S]*"\(prefers-reduced-motion: reduce\)"/u,
    );
    assert.match(
      motion,
      /!mobileCardMedia\.matches \|\|[\s\S]*reducedMotionMedia\.matches \|\|[\s\S]*!\("IntersectionObserver" in window\)/u,
    );
    assert.match(
      motion,
      /reducedMotionMedia\.addEventListener\([\s\S]*"change",[\s\S]*scheduleMobileCardObserverRefresh/u,
    );
    assert.match(
      motion,
      /reducedMotionMedia\.removeEventListener\([\s\S]*"change",[\s\S]*scheduleMobileCardObserverRefresh/u,
    );
    assert.match(
      motion,
      /const mobileProductCardRevealRootMargin = "-49% 0px -49% 0px";/u,
    );
    assert.match(
      motion,
      /new IntersectionObserver\([\s\S]*intersectionRatio >=[\s\S]*mobileProductCardRevealThreshold/u,
    );
    assert.match(
      motion,
      /rootMargin: mobileProductCardRevealRootMargin,[\s\S]*threshold: mobileProductCardRevealThreshold/u,
    );
    assert.match(motion, /pageRoot\.dataset\.mobileProductCards = "ready";/u);
    assert.match(
      motion,
      /new IntersectionObserver\([\s\S]*entries\.forEach\([\s\S]*pageRoot\.dataset\.mobileProductCards = "ready";/u,
    );
    assert.match(motion, /card\.dataset\.mobileActive = "false";/u);
    assert.match(motion, /new MutationObserver\(/u);
    assert.match(
      motion,
      /cardGridObserver\.observe\(contentRoot, \{ childList: true, subtree: true \}\)/u,
    );
    assert.match(motion, /cardObserver\?\.disconnect\(\)/u);
    assert.match(motion, /const searchParamsKey = useSearchParams\(\)\.toString\(\)/u);
    assert.match(motion, /\[pathname, searchParamsKey\]/u);
    assert.match(shell, /<Suspense fallback=\{null\}>[\s\S]*<StorefrontMotion \/>/u);
    assert.match(motion, /data-motion-ingredient-drift/);
    assert.match(home, /data-motion-compose/);
    assert.match(home, /data-motion-compose-piece/);
    assert.match(home, /aria-labelledby="oil-concentration-heading"/u);
    assert.match(
      motion,
      /toArray<HTMLElement>\("\[data-motion-compose\]", contentRoot\)[\s\S]*scaleX: 0\.92,[\s\S]*filter: "blur\(3px\)",[\s\S]*stagger: \{ each: 0\.032, from: "center" \},[\s\S]*start: "top 84%",[\s\S]*once: true/u,
    );
    assert.match(
      motion,
      /toArray<HTMLElement>\(\s*"\[data-motion-product-card\]"/u,
    );
    assert.match(motion, /groupElementsByOffsetTop\(cards\)/u);
    assert.match(motion, /const rowTop = Math\.round\(element\.offsetTop\)/u);
    assert.match(
      motion,
      /scrollTrigger:\s*\{\s*trigger,\s*start:\s*"top 91%"/u,
    );
    assert.match(
      motion,
      /filter\(\(element\) => !griddedProductCards\.has\(element\)\)/u,
    );
    assert.doesNotMatch(
      motion,
      /data-motion-product-card[\s\S]{0,300}delay:\s*Math\.min\(index/u,
    );
    assert.match(motion, /element\.dataset\.driftX/);
    assert.match(motion, /element\.dataset\.driftY/);
    assert.match(motion, /pin:\s*true/);
    assert.match(motion, /anticipatePin:\s*1/);
    assert.match(motion, /ScrollTrigger\.addEventListener\("refreshInit", layoutArc\)/u);
    assert.match(motion, /ScrollTrigger\.removeEventListener\("refreshInit", layoutArc\)/u);
    assert.match(motion, /section\.dataset\.arcReady = "true"/u);
    assert.match(motion, /delete section\.dataset\.arcReady/u);
    assert.match(motion, /start: \(\) => `top\+=\$\{naturalTop\(index\)\} bottom`/u);
    assert.match(motion, /attachContinuousMotionGuard\(element, float\)/u);
    assert.match(motion, /"\[data-product-sticky-top\]"/u);
    assert.match(motion, /"\[data-product-sticky-bottom\]"/u);
    assert.match(motion, /trigger: productHero,[\s\S]*start: "bottom top",[\s\S]*end: "\+=64",[\s\S]*scrub: 0\.35/u);
    assert.match(motion, /start: "bottom top-=1"[\s\S]*onLeaveBack/u);
    assert.doesNotMatch(motion, /data-motion-trust/);
    assert.doesNotMatch(motion, /data-motion-rule/);
    assert.doesNotMatch(motion, /clipPath/);
    assert.doesNotMatch(motion, /Lenis/);

    assert.match(hero, /gsap\.matchMedia\(/);
    assert.match(hero, /prefers-reduced-motion: no-preference/);
    assert.doesNotMatch(hero, /headingRef/);
    assert.doesNotMatch(hero, /attachContinuousMotionGuard/);
    assert.match(hero, /aura-hero-bottle-breathe/);
    assert.match(hero, /xPercent: direction \* 70/);
    assert.match(globals, /\.aura-hero-bottle-breathe \{\s*animation: aura-hero-bottle-breathe 4\.4s ease-in-out infinite;/u);
    assert.match(hero, /cn\(/);
    assert.match(hero, /floating \? "overflow-visible" : "overflow-hidden"/);
    assert.match(hero, /perfume-aura-100ml-floating-clean\.webp/);
    assert.match(
      hero,
      /const fallbackProduct:[\s\S]*name: "Inspired Series",[\s\S]*imageAlt:[\s\S]*"Perfume Aura Inspired Series matte black 100 ml bottle with gold details"/u,
    );
    assert.match(
      hero,
      /const signatureSeriesProduct:[\s\S]*name: "Signature Series",[\s\S]*image: "\/images\/signature-series-100ml-floating-dark-stage\.webp",[\s\S]*floating: true,[\s\S]*floatingScaleClassName:[\s\S]*rotate-\[5deg\][\s\S]*href: "\/shop\?collection=signature"/u,
    );
    assert.match(
      hero,
      /const slides = fallbackSlides;/u,
    );
    assert.match(
      hero,
      /const fallbackSlides:[\s\S]*\[\s*fallbackProduct,\s*signatureSeriesProduct,/u,
    );
    assert.doesNotMatch(hero, /Tidal composition|Petal composition/u);
    assert.doesNotMatch(hero, /azure-tides-50ml|petalia-noir-50ml/u);
    assert.doesNotMatch(hero, /perfume-aura-100ml-floating\.png/);
    assert.match(hero, /Show previous featured scent/);
    assert.match(hero, /Show next featured scent/);
    assert.match(hero, /const heroSwipeThreshold = 48/);
    assert.match(hero, /onTouchStart=\{handleTouchStart\}/);
    assert.match(hero, /onTouchEnd=\{handleTouchEnd\}/);
    assert.match(hero, /onTouchCancel=\{handleTouchCancel\}/);
    assert.match(hero, /\[touch-action:pan-y_pinch-zoom\]/);
    assert.match(
      hero,
      /Math\.abs\(deltaX\) <= Math\.abs\(deltaY\)[\s\S]*rotate\(deltaX < 0 \? 1 : -1\)/u,
    );
    assert.match(hero, /data-testid="hero-scent-name"[^>]*shrink-0 px-3 text-center[^>]*text-\[var\(--aura-ivory\)\]/u);
    assert.match(hero, /aria-hidden="true" className="h-px flex-1 border-t border-dashed border-white\/20 sm:hidden"/u);
    assert.doesNotMatch(hero, /filter:\s*"blur/);
    assert.doesNotMatch(hero, /setInterval|autoplay/i);

    assert.match(about, /className="aura-about-hero__photo[^"]*" aria-hidden="true">\s*<Image\s+data-motion-parallax/u);
    assert.match(globals, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.aura-about-hero__photo \{\s*animation: aura-about-hero-settle/u);
    assert.doesNotMatch(about, /AboutBottleStage|setInterval/u);

    assert.match(home, /data-motion-arc-pin/);
    assert.match(home, /data-motion-arc-heading/);
    assert.match(home, /viewBox="0 -12 1000 340"/);
    assert.match(home, /max-w-\[56rem\][\s\S]*sm:max-w-\[64rem\]/);
    assert.match(home, /aria-labelledby="why-perfume-aura-heading"/u);
    assert.match(home, /data-motion-stack-section/u);
    assert.match(home, /aria-labelledby="four-ways-heading"/u);
    assert.match(home, /<ol className="aura-stack /u);
    assert.match(globals, /\.aura-stack__item \{\s*position: sticky;/u);
    assert.match(globals, /height: calc\(var\(--aura-stack-card\) - \(var\(--aura-stack-index\) \* var\(--aura-stack-bar\)\)\);/u);
    assert.match(globals, /@media \(max-height: 34rem\) \{\s*\.aura-stack__item \{\s*position: static;/u);
    assert.match(globals, /\.aura-arc\[data-arc-ready="true"\] \.aura-arc__stage/u);
    assert.match(home, /<HomeReviews \/>/u);
    assert.match(reviews, /render=\{<Link href="\/fragrance-guide" \/>\}[\s\S]*aura-cream-action[\s\S]*Browse the scent guide/u);
    assert.doesNotMatch(reviews, /Browse the scent guide[\s\S]*underline underline-offset-8/u);
    assert.doesNotMatch(reviews, /setInterval|autoplay/i);
    assert.match(reviews, /previousLabel="Previous review"[\s\S]*nextLabel="Next review"/u);
    assert.match(motion, /\[data-motion-letters\][\s\S]*\[data-motion-letter\]/u);
    assert.match(globals, /\[data-motion-stack-card\],\s*\[data-motion-float-loop\] \{\s*transform: none !important;/u);

    const reducedMotion = globals.match(
      /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*)\}\s*$/,
    );
    assert.ok(reducedMotion?.[1], "reduced-motion fallback must exist");
    assert.doesNotMatch(
      reducedMotion[1],
      /\[data-header-logo-(?:icon|wordmark)\]/,
    );
  });

  it("keeps header compact ownership and continuous-motion cleanup seams", async () => {
    const [motion, header, continuous] = await Promise.all([
      readStorefront("../components/storefront-motion.tsx"),
      readStorefront("../components/site-header.tsx"),
      readStorefront("./continuous-motion.ts"),
    ]);

    assert.match(motion, /data-header-logo-icon/);
    assert.match(motion, /data-header-logo-wordmark/);
    assert.match(motion, /attachContinuousMotionGuard\(element, marquee\)/);
    assert.match(header, /data-compact=\{compact \? "true" : "false"\}/);
    assert.match(
      header,
      /window\.scrollY > compactHeaderScrollY\(window\.innerWidth\)/,
    );
    assert.match(motion, /compactHeaderScrollY\(window\.innerWidth\)/);
    assert.match(header, /window\.requestAnimationFrame\(update\)/u);
    assert.match(header, /window\.cancelAnimationFrame\(updateFrame\)/u);
    assert.match(header, /desktopNavigationRef\.current\?\.contains\(document\.activeElement\)/u);
    assert.match(header, /restoreCompactControlFocusRef\.current = true/u);
    assert.match(header, /menuTriggerRef\.current\?\.focus\(\{ preventScroll: true \}\)/u);
    assert.match(continuous, /visibilitychange/);
    assert.match(continuous, /mouseenter/);
    assert.match(continuous, /focusin/);
    assert.match(continuous, /removeEventListener/);
  });

  it("records scroll history after scrolling settles and plays entrances once", async () => {
    const motion = await readStorefront("../components/storefront-motion.tsx");

    assert.doesNotMatch(motion, /requestAnimationFrame\(\(\) => \{\s*recordFrame/u);
    assert.match(motion, /window\.setTimeout\(writeScrollPosition, scrollRecordDelayMs\)/u);
    assert.match(motion, /document\.addEventListener\("click", flushScrollPosition, \{ capture: true \}\)/u);
    assert.match(motion, /window\.addEventListener\("pagehide", flushScrollPosition\)/u);
    assert.match(motion, /\.toArray<HTMLElement>\("\[data-motion-copy\]", contentRoot\)\s*\.filter\(hasPendingMotion\)/u);
    assert.match(motion, /const row = cardRow\.filter\(hasPendingMotion\);/u);
    assert.match(motion, /onEnter: \(\) => markEnteredMotion\(row\)/u);
  });
});
