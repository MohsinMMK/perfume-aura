"use client";

import { HStack } from "@astryxdesign/core/HStack";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Text } from "@astryxdesign/core/Text";
import { paginationHref } from "@/lib/pagination";

type Props = {
  pathname: string;
  page: number;
  totalPages: number;
  total: number;
  search?: Record<string, string | number | undefined>;
  pageParam?: string;
  /** Names the control when a page has two lists. */
  label?: string;
};

export function PaginationNav({
  pathname,
  page,
  totalPages,
  total,
  search = {},
  pageParam = "page",
  label = "Pages",
}: Props) {
  if (totalPages <= 1) return null;
  return (
    <HStack
      justify="between"
      align="center"
      gap={3}
      wrap="wrap"
      className="border-t border-border px-4 py-3"
    >
      <Text size="sm" color="secondary" aria-live="polite">
        Page {page} of {totalPages} · {total} {total === 1 ? "record" : "records"}
      </Text>
      <Pagination
        page={page}
        totalPages={totalPages}
        label={label}
        variant="compact"
        size="sm"
        getPageHref={(next) => paginationHref(pathname, next, search, pageParam)}
        // The page links navigate on their own.
        onChange={() => {}}
        className="pointer-coarse:[&_a]:min-h-11 pointer-coarse:[&_a]:min-w-11"
      />
    </HStack>
  );
}
