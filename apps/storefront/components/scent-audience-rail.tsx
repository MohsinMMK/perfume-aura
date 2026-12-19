import type { ReactNode } from "react";
import { RailArrows } from "./rail-arrows";

// One horizontally scrolling row of product cards with previous/next
// controls. Only the arrow buttons run on the client.
export function ScentAudienceRail({
  id,
  label,
  header,
  children,
}: Readonly<{
  id: string;
  label: string;
  header: ReactNode;
  children: ReactNode;
}>) {
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-dashed border-[color:var(--aura-rule)] pb-5">
        <div className="min-w-0">{header}</div>
        <RailArrows trackId={id} previousLabel={`Previous ${label.toLowerCase()}`} nextLabel={`Next ${label.toLowerCase()}`} stepBy="view" className="hidden shrink-0 gap-3 sm:flex" />
      </div>
      {/* Layout containment keeps off-screen cards from widening the phone
          layout viewport, as in the reviews rail. */}
      <ul
        id={id}
        tabIndex={0}
        aria-label={label}
        data-scroll-rail
        className="shop-listing-rail mt-6 flex snap-x [contain:layout] snap-mandatory gap-[var(--aura-gap)] overflow-x-auto pb-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)] lg:gap-[var(--aura-gap-lg)]"
      >
        {children}
      </ul>
    </div>
  );
}
