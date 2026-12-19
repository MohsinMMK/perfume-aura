"use client";

import { useEffect, useState } from "react";

// Shared previous/next behaviour for horizontal card rails: tracks whether
// the rail is at either end and steps it by one card or one view of cards.
export function useRailScroll(trackId: string, stepBy: "card" | "view") {
  const [edges, setEdges] = useState({ atStart: true, atEnd: false });

  useEffect(() => {
    const track = document.getElementById(trackId);
    if (!track) return;
    const syncEdges = () =>
      setEdges({
        atStart: track.scrollLeft <= 4,
        atEnd: track.scrollLeft + track.clientWidth >= track.scrollWidth - 4,
      });
    const firstSync = requestAnimationFrame(syncEdges);
    track.addEventListener("scroll", syncEdges, { passive: true });
    window.addEventListener("resize", syncEdges);
    return () => {
      cancelAnimationFrame(firstSync);
      track.removeEventListener("scroll", syncEdges);
      window.removeEventListener("resize", syncEdges);
    };
  }, [trackId]);

  const step = (direction: 1 | -1) => {
    if (direction === 1 ? edges.atEnd : edges.atStart) return;
    const track = document.getElementById(trackId);
    const card = track?.firstElementChild;
    if (!track || !(card instanceof HTMLElement)) return;
    const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Step from the nearest card, so quick repeat presses each move evenly.
    const stepWidth = card.offsetWidth + gap;
    const count =
      stepBy === "view"
        ? Math.max(1, Math.floor((track.clientWidth + gap) / stepWidth))
        : 1;
    track.scrollTo({
      left: (Math.round(track.scrollLeft / stepWidth) + direction * count) * stepWidth,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  return { edges, step };
}
