// The homepage opening plays once per browser session, never under reduced
// motion, and never without JavaScript: the server renders it hidden and a
// pre-paint gate opts in. A CSS failsafe hides it even if hydration fails.
const openingIntroSessionKey = "pa_opening_intro_seen";
export const openingIntroEndEvent = "aura:opening-intro-end";
const openingIntroPlayingSelector =
  '[data-opening-intro][data-state="play"]';

// Matches the CSS failsafe (5s delay + 300ms fade). If the opening never hands
// over (hydration or the motion chunk failed), the gate releases the page
// itself so paused hero/header animations and waiting effects still run.
const openingIntroFailsafeMs = 5300;

// The opening covers the page, so a slow connection must not wait behind it.
// If the motion has not started by now, the gate shows the page instead.
const openingIntroStartDeadlineMs = 1200;

export const openingIntroGateScript = `(function(){try{var e=document.querySelector("[data-opening-intro]");if(!e||window.matchMedia("(prefers-reduced-motion: reduce)").matches||window.sessionStorage.getItem("${openingIntroSessionKey}"))return;window.sessionStorage.setItem("${openingIntroSessionKey}","1");e.setAttribute("data-state","play");var f=function(){if(e.getAttribute("data-state")!=="play")return;e.setAttribute("data-state","done");window.dispatchEvent(new Event("${openingIntroEndEvent}"))};window.setTimeout(function(){if(!e.hasAttribute("data-moving"))f()},${openingIntroStartDeadlineMs});window.setTimeout(f,${openingIntroFailsafeMs})}catch(t){}})();`;

export function isOpeningIntroPlaying(): boolean {
  return document.querySelector(openingIntroPlayingSelector) !== null;
}

// Runs `callback` once the opening has handed the page over, immediately when
// no opening is playing. Returns a cleanup for effects that unmount first.
export function afterOpeningIntro(callback: () => void): () => void {
  if (!isOpeningIntroPlaying()) {
    callback();
    return () => {};
  }

  const handleEnd = () => callback();
  window.addEventListener(openingIntroEndEvent, handleEnd, { once: true });
  return () => window.removeEventListener(openingIntroEndEvent, handleEnd);
}
