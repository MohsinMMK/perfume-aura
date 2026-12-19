"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { useRailScroll } from "@/lib/use-rail-scroll";

const arrowClassName =
  "grid size-12 shrink-0 place-items-center rounded-full border border-[color:rgb(245_228_199_/_55%)] transition-colors hover:bg-[var(--aura-ivory)] hover:text-[var(--aura-ink)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)] aria-disabled:pointer-events-none aria-disabled:opacity-30";

// Previous/next buttons for a horizontal rail rendered elsewhere (by id), so
// the rail and its cards can stay server-rendered.
export function RailArrows({
  trackId,
  previousLabel,
  nextLabel,
  stepBy,
  className,
  buttonClassName = "",
}: Readonly<{
  trackId: string;
  previousLabel: string;
  nextLabel: string;
  stepBy: "card" | "view";
  className: string;
  buttonClassName?: string;
}>) {
  const { edges, step } = useRailScroll(trackId, stepBy);

  return (
    <div className={className}>
      <button type="button" aria-label={previousLabel} aria-controls={trackId} aria-disabled={edges.atStart} onClick={() => step(-1)} className={`${arrowClassName} ${buttonClassName}`}>
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.8} aria-hidden="true" className="size-6" />
      </button>
      <button type="button" aria-label={nextLabel} aria-controls={trackId} aria-disabled={edges.atEnd} onClick={() => step(1)} className={`${arrowClassName} ${buttonClassName}`}>
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.8} aria-hidden="true" className="size-6" />
      </button>
    </div>
  );
}
