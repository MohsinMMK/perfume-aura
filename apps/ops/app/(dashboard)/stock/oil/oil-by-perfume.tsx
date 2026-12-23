import Form from "next/form";
import Link from "next/link";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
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
import { FormDialog } from "@/components/astryx/form-dialog";
import { LevelBar } from "@/components/astryx/level-bar";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { FormField } from "@/components/form-field";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { SortHeader, type SortLinks } from "@/components/navigation/sort-header";
import { PaginationNav } from "@/components/pagination-nav";
import { OilCorrectForm } from "@/components/stock/oil-correct-form";
import { ReceiveOilForm } from "@/components/stock/receive-oil-form";
import type { OilFilter, OilPerfumeRow } from "@/lib/oil-reads";
import { paginationHref, type PaginatedResult } from "@/lib/pagination";
import type { StatusWord } from "@/lib/status-words";
import { formatKgBottles, formatVolume } from "@/lib/volume";

const PATH = "/stock/oil";

const filters: { value: OilFilter; label: string }[] = [
  { value: "with", label: "With oil" },
  { value: "low", label: "Low" },
  { value: "none", label: "No oil yet" },
  { value: "all", label: "All" },
];

const statusWords: Record<OilPerfumeRow["status"], StatusWord> = {
  ok: { label: "Enough", tone: "success" },
  low: { label: "Low", tone: "warning" },
  out: { label: "Used up", tone: "error" },
  none: { label: "No oil yet", tone: "neutral" },
  archived: { label: "Archived", tone: "neutral" },
};

const emptyWords: Record<OilFilter, { title: string; description: string }> = {
  with: { title: "No oil on the shelf", description: "Press Add oil when you buy some." },
  low: { title: "No oil is running low", description: "Nothing to buy right now." },
  none: { title: "Every perfume has had oil", description: "Press Add oil when you buy more." },
  all: { title: "No perfumes yet", description: "Add a perfume first, then its oil." },
};

type RowAccess = { canAdd: boolean; canCorrect: boolean; canViewCost: boolean };

type Props = RowAccess & {
  result: PaginatedResult<OilPerfumeRow>;
  filter: OilFilter;
  q: string;
  sort: string | undefined;
};

export function OilByPerfume({ result, filter, q, sort, ...access }: Props) {
  const filterParam = filter === "with" ? undefined : filter;
  const search = q || undefined;
  return (
    <SectionCard
      title="Oil by perfume"
      description="Can make counts oil only. Sizes share the same oil, so it is one size or the other."
    >
      <VStack gap={4} padding={4}>
        <FilterTabs
          label="Show perfumes"
          value={filter}
          tabs={filters.map(({ value, label }) => ({
            value,
            label,
            href: paginationHref(PATH, 1, {
              filter: value === "with" ? undefined : value,
              q: search,
              sort,
            }),
          }))}
        />
        <Form action={PATH} role="search">
          {filterParam ? <input type="hidden" name="filter" value={filterParam} /> : null}
          {sort ? <input type="hidden" name="sort" value={sort} /> : null}
          <HStack gap={2} align="end" wrap="wrap">
            <FormField
              key={q}
              id="oil-search"
              name="q"
              label="Search by perfume or series"
              defaultValue={q}
              className="min-w-0 flex-1 sm:max-w-sm"
            />
            <Button type="submit" label="Search" variant="secondary" />
          </HStack>
        </Form>
      </VStack>
      {result.items.length === 0 ? (
        <NothingFound filter={filter} q={q} />
      ) : (
        <>
          <PerfumeTable
            rows={result.items}
            access={access}
            links={{ pathname: PATH, search: { filter: filterParam, q: search }, sort }}
          />
          <PerfumeList rows={result.items} access={access} />
        </>
      )}
      <PaginationNav
        pathname={PATH}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        search={{ filter: filterParam, q: search, sort }}
      />
    </SectionCard>
  );
}

function NothingFound({ filter, q }: { filter: OilFilter; q: string }) {
  if (!q) return <EmptyState headingLevel={3} {...emptyWords[filter]} />;
  const isAll = filter === "all";
  return (
    <EmptyState
      headingLevel={3}
      title={`No match for “${q}”`}
      description={isAll ? "Check the spelling, or clear the search." : "It may be under another filter."}
      actions={
        <Button
          variant="secondary"
          label={isAll ? "Clear search" : "Search all perfumes"}
          href={paginationHref(PATH, 1, { filter: "all", q: isAll ? undefined : q })}
        />
      }
    />
  );
}

function PerfumeTable({
  rows,
  access,
  links,
}: {
  rows: OilPerfumeRow[];
  access: RowAccess;
  links: SortLinks;
}) {
  return (
    <div className="hidden md:block">
      <Table hasHover>
        <TableHeader>
          <TableRow isHeaderRow>
            <SortHeader links={links} sortKey="name" className="min-w-40">
              Perfume
            </SortHeader>
            <SortHeader links={links} sortKey="left" first="descending" className="w-52 min-w-44">
              Left
            </SortHeader>
            <SortHeader links={links} sortKey="used" first="descending" className="w-36 text-right">
              Used in 30 days
            </SortHeader>
            <TableHeaderCell className="w-36">Lasts</TableHeaderCell>
            <TableHeaderCell className="w-32 text-right">Can make</TableHeaderCell>
            <TableHeaderCell className="w-32">Status</TableHeaderCell>
            {access.canAdd || access.canCorrect ? (
              <TableHeaderCell className="w-40 text-right">
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.productId}>
              <TableCell>
                <PerfumeName row={row} />
              </TableCell>
              <TableCell>
                <OilLeft row={row} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {row.usedMl > 0 ? (
                  <VStack gap={0.5} align="end">
                    <Text hasTabularNumbers>{formatVolume(row.usedLast30DaysMl)}</Text>
                    <Text size="sm" color="secondary" hasTabularNumbers>
                      {formatVolume(row.usedMl)} in total
                    </Text>
                  </VStack>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-nowrap">{lastsWords(row)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {row.canMake.map(({ sizeMl, bottles }) => (
                  <div key={sizeMl} className="whitespace-nowrap">
                    {bottles} × {sizeMl} ml
                  </div>
                ))}
              </TableCell>
              <TableCell>
                <StatusText status={statusWords[row.status]} />
              </TableCell>
              {access.canAdd || access.canCorrect ? (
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

function PerfumeList({ rows, access }: { rows: OilPerfumeRow[]; access: RowAccess }) {
  return (
    <div className="md:hidden">
      <List hasDividers>
        {rows.map((row) => {
          const facts = [
            row.usedMl > 0
              ? `Used ${formatVolume(row.usedLast30DaysMl)} in 30 days, ${formatVolume(row.usedMl)} in total`
              : "",
            lastsWords(row) ? `Lasts: ${lastsWords(row).toLowerCase()}` : "",
            row.canMake.length > 0
              ? `Can make ${row.canMake.map((size) => `${size.bottles} × ${size.sizeMl} ml`).join(" or ")}`
              : "",
          ].filter(Boolean);
          return (
            <ListItem
              key={row.productId}
              align="start"
              label={<PerfumeName row={row} />}
              endContent={<StatusText status={statusWords[row.status]} />}
              description={
                <VStack gap={2} className="pt-2">
                  <OilLeft row={row} />
                  {facts.map((fact) => (
                    <Text key={fact} as="p" size="sm" color="secondary">
                      {fact}
                    </Text>
                  ))}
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

function PerfumeName({ row }: { row: OilPerfumeRow }) {
  return (
    <VStack gap={0.5}>
      <Link
        href={`/products/${row.productId}`}
        className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
      >
        {row.productName}
      </Link>
      {row.seriesName ? (
        <Text size="sm" color="secondary">
          {row.seriesName}
        </Text>
      ) : null}
    </VStack>
  );
}

function OilLeft({ row }: { row: OilPerfumeRow }) {
  if (row.leftMl === 0) return <Text color="secondary">None</Text>;
  return (
    <VStack gap={0.5}>
      <LevelBar
        label={`${row.productName} oil left`}
        value={row.leftMl}
        max={row.openedMl}
        valueLabel={`${formatVolume(row.leftMl)} of ${formatVolume(row.openedMl)}`}
        lowAt={row.lowAtMl ?? undefined}
      />
      <Text size="sm" color="secondary" hasTabularNumbers>
        {formatKgBottles(row.leftMl)}
        {row.heldMl > 0 ? ` · ${formatVolume(row.heldMl)} held` : ""}
      </Text>
    </VStack>
  );
}

/** Blank without recent sales: nothing to work it out from. */
function lastsWords({ daysLeft, leftMl }: OilPerfumeRow): string {
  if (daysLeft === null || leftMl === 0) return "";
  if (daysLeft > 365) return "Over a year";
  if (daysLeft < 1) return "Under a day";
  return `About ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
}

function RowActions({ row, access }: { row: OilPerfumeRow; access: RowAccess }) {
  const perfume = { id: row.productId, name: row.productName, seriesName: row.seriesName };
  const hasPurchases = row.status !== "none";
  return (
    <HStack gap={1} className="md:justify-end pointer-coarse:[&_button]:min-h-11">
      {access.canAdd && row.status !== "archived" ? (
        <FormDialog
          label="Add"
          accessibleLabel={`Add oil for ${row.productName}`}
          title="Add oil"
          subtitle={row.productName}
          size="sm"
        >
          <ReceiveOilForm
            perfumes={[perfume]}
            perfumeId={row.productId}
            canViewCost={access.canViewCost}
          />
        </FormDialog>
      ) : null}
      {access.canCorrect && hasPurchases ? (
        <FormDialog
          label="Correct"
          accessibleLabel={`Correct the oil count for ${row.productName}`}
          title="Correct count"
          subtitle={row.productName}
          size="sm"
          variant="ghost"
        >
          <OilCorrectForm
            perfumes={[{ ...perfume, leftMl: row.leftMl, heldMl: row.heldMl }]}
            perfumeId={row.productId}
          />
        </FormDialog>
      ) : null}
    </HStack>
  );
}
