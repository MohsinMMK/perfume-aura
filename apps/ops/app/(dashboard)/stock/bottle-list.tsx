import Link from "next/link";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { ListSearch } from "@/components/navigation/list-search";
import { SortHeader, type SortLinks } from "@/components/navigation/sort-header";
import { PaginationNav } from "@/components/pagination-nav";
import { CanMake } from "@/components/stock/can-make";
import { BottleRowActions } from "@/components/stock/variant-stock-dialogs";
import { bottleStatus } from "@/lib/bottle-status";
import type { BottleFilter, BottleRow } from "@/lib/bottles";
import { formatQty } from "@/lib/money";
import { paginationHref, type PaginatedResult } from "@/lib/pagination";
import type { VariantCapacityRow } from "@/lib/production";

const PATH = "/stock";

const filters: { value: BottleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "in", label: "In stock" },
  { value: "low", label: "Low" },
];

const emptyWords: Record<BottleFilter, { title: string; description: string }> = {
  all: { title: "No bottles yet", description: "Add a perfume with a size, and it shows here." },
  in: {
    title: "No ready bottles",
    description: "Perfumes are filled when they sell. Press Add on a size to keep some ready.",
  },
  low: { title: "No bottles are running low", description: "Nothing to refill right now." },
};

type RowAccess = { canAdd: boolean; canCorrect: boolean };

type Props = {
  result: PaginatedResult<BottleRow>;
  capacity: Record<string, VariantCapacityRow>;
  show: BottleFilter;
  q: string;
  sort: string | undefined;
  /** Held and free only say something while a website checkout holds a bottle. */
  hasHeld: boolean;
  access: RowAccess;
};

export function BottleList({ result, capacity, show, q, sort, hasHeld, access }: Props) {
  const showParam = show === "all" ? undefined : show;
  const search = q || undefined;
  const parts = { rows: result.items, capacity, hasHeld, access };
  return (
    <SectionCard
      title="Bottles by perfume"
      description="Can make is for one size at a time: sizes share the same oil, so do not add them up."
    >
      <VStack gap={4} padding={4}>
        <FilterTabs
          label="Show bottles"
          value={show}
          tabs={filters.map(({ value, label }) => ({
            value,
            label,
            href: paginationHref(PATH, 1, {
              show: value === "all" ? undefined : value,
              q: search,
              sort,
            }),
          }))}
        />
        <ListSearch
          pathname={PATH}
          label="Search by perfume"
          value={q}
          filters={{ show: showParam, sort }}
        />
      </VStack>
      {result.items.length === 0 ? (
        <NothingFound show={show} q={q} />
      ) : (
        <>
          <BottleTable {...parts} links={{ pathname: PATH, search: { show: showParam, q: search }, sort }} />
          <BottleCards {...parts} />
        </>
      )}
      <PaginationNav
        pathname={PATH}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        search={{ show: showParam, q: search, sort }}
      />
    </SectionCard>
  );
}

function NothingFound({ show, q }: { show: BottleFilter; q: string }) {
  if (!q) return <EmptyState headingLevel={3} {...emptyWords[show]} />;
  const isAll = show === "all";
  return (
    <EmptyState
      headingLevel={3}
      title={`No match for “${q}”`}
      description={isAll ? "Check the spelling, or clear the search." : "It may be under another filter."}
      actions={
        <Button
          variant="secondary"
          label={isAll ? "Clear search" : "Search all bottles"}
          href={paginationHref(PATH, 1, { q: isAll ? undefined : q })}
        />
      }
    />
  );
}

type RowsProps = {
  rows: BottleRow[];
  capacity: Record<string, VariantCapacityRow>;
  hasHeld: boolean;
  access: RowAccess;
};

function BottleTable({ rows, capacity, hasHeld, access, links }: RowsProps & { links: SortLinks }) {
  const hasActions = access.canAdd || access.canCorrect;
  return (
    <div className="hidden md:block">
      <Table hasHover>
        <TableHeader>
          <TableRow isHeaderRow>
            <SortHeader links={links} sortKey="name" className="min-w-40">
              Perfume
            </SortHeader>
            <SortHeader links={links} sortKey="size" className="w-24 text-right">
              Size
            </SortHeader>
            <SortHeader links={links} sortKey="stock" first="descending" className="w-28 text-right">
              On hand
            </SortHeader>
            {hasHeld ? (
              <>
                <TableHeaderCell className="w-20 text-right">Held</TableHeaderCell>
                <TableHeaderCell className="w-20 text-right">Free</TableHeaderCell>
              </>
            ) : null}
            <TableHeaderCell className="w-44 text-right">Can make</TableHeaderCell>
            <SortHeader links={links} sortKey="sold" first="descending" className="w-36 text-right">
              Sold in 30 days
            </SortHeader>
            <TableHeaderCell className="w-40">Status</TableHeaderCell>
            {hasActions ? (
              <TableHeaderCell className="w-40 text-right">
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.variantId}>
              <TableCell>
                <PerfumeLink row={row} />
              </TableCell>
              <TableCell className="text-right tabular-nums">{row.sizeMl} ml</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatQty(row.quantityOnHand)}
              </TableCell>
              {hasHeld ? (
                <>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(row.qtyReserved)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(row.quantityOnHand - row.qtyReserved)}
                  </TableCell>
                </>
              ) : null}
              <TableCell className="text-right">
                <CanMake capacity={capacity[row.variantId]} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatQty(row.soldInPeriod)}
              </TableCell>
              <TableCell>
                <StatusText status={rowStatus(row, capacity)} />
              </TableCell>
              {hasActions ? (
                <TableCell className="text-right">
                  <RowActions row={row} access={access} />
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function BottleCards({ rows, capacity, hasHeld, access }: RowsProps) {
  return (
    <div className="md:hidden">
      <List hasDividers>
        {rows.map((row) => {
          const made = capacity[row.variantId];
          const facts = [
            `${formatQty(row.quantityOnHand)} on hand`,
            hasHeld && row.qtyReserved > 0
              ? `${formatQty(row.qtyReserved)} held, ${formatQty(row.quantityOnHand - row.qtyReserved)} free`
              : null,
            made && !made.blocker ? `can make ${formatQty(made.canMake)}` : null,
            `${formatQty(row.soldInPeriod)} sold in 30 days`,
          ].filter(Boolean);
          return (
            <ListItem
              key={row.variantId}
              align="start"
              label={
                <>
                  <PerfumeLink row={row} /> {row.sizeMl} ml
                </>
              }
              endContent={<StatusText status={rowStatus(row, capacity)} />}
              description={
                <VStack gap={2}>
                  <Text as="p" size="sm" color="secondary">
                    {facts.join(" · ")}
                  </Text>
                  {made?.blocker ? (
                    <Text as="p" size="sm" color="secondary">
                      {made.blocker}
                    </Text>
                  ) : null}
                  <RowActions row={row} access={access} />
                </VStack>
              }
            />
          );
        })}
      </List>
    </div>
  );
}

function rowStatus(row: BottleRow, capacity: Record<string, VariantCapacityRow>) {
  return bottleStatus({ ...row, canMake: capacity[row.variantId]?.canMake ?? null });
}

function PerfumeLink({ row }: { row: BottleRow }) {
  return (
    <Link
      href={`/products/${row.productId}`}
      className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
    >
      {row.productName}
    </Link>
  );
}

function RowActions({ row, access }: { row: BottleRow; access: RowAccess }) {
  return (
    <BottleRowActions
      bottle={{
        variantId: row.variantId,
        label: `${row.productName} ${row.sizeMl} ml`,
        onHand: row.quantityOnHand,
        held: row.qtyReserved,
      }}
      canAdd={access.canAdd && row.isActive}
      canCorrect={access.canCorrect && row.isActive}
    />
  );
}
