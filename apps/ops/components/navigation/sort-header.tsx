import type { ReactNode } from "react";
import Link from "next/link";
import { TableHeaderCell } from "@astryxdesign/core/Table";
import { cn } from "@/lib/cn";
import { paginationHref } from "@/lib/pagination";
import {
  nextSort,
  sortDirection,
  type SortDirection,
  type SortKey,
  type SortList,
} from "@/lib/table-sort";

/** Where a sorted list lives: its page, the filters to keep, and its order now. */
export type SortLinks = {
  pathname: string;
  search: Readonly<Record<string, string | undefined>>;
  sort: string | undefined;
};

const arrows: Record<SortDirection, string> = { ascending: "↑", descending: "↓" };

/** A column heading that orders the whole list, back on page 1. */
export function SortHeader({
  links,
  sortKey,
  first,
  className,
  children,
}: {
  /** Leave out where the list cannot be ordered; the heading is then plain. */
  links: SortLinks | undefined;
  sortKey: SortKey<SortList>;
  /** The order the first press asks for. */
  first?: SortDirection;
  className?: string;
  children: ReactNode;
}) {
  if (!links) return <TableHeaderCell className={className}>{children}</TableHeaderCell>;
  const direction = sortDirection(links.sort, sortKey);
  return (
    <TableHeaderCell className={className} aria-sort={direction}>
      <Link
        href={paginationHref(links.pathname, 1, {
          ...links.search,
          sort: nextSort(links.sort, sortKey, first),
        })}
        scroll={false}
        className="inline-flex items-center gap-1 underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
      >
        {children}
        <span aria-hidden="true" className={cn(!direction && "opacity-50")}>
          {direction ? arrows[direction] : "↕"}
        </span>
      </Link>
    </TableHeaderCell>
  );
}
