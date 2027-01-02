import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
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
import { StatusText } from "@/components/astryx/status-text";
import { CatalogEmptyState, DbUnavailableState } from "@/components/db-empty-state";
import { SortHeader, type SortLinks } from "@/components/navigation/sort-header";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import {
  PerfumeFilters,
  type PerfumeStatusFilter,
} from "@/components/products/perfume-filters";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { listActiveSeriesOptions } from "@/lib/production";
import { listProducts, type ProductListItem } from "@/lib/products";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";
import { parseSort } from "@/lib/table-sort";
import { formatVolume } from "@/lib/volume";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perfumes" };

type SearchParams = { q?: string; status?: string; series?: string; sort?: string; page?: string };

function parseStatus(raw: string | undefined): PerfumeStatusFilter {
  return raw === "archived" || raw === "all" ? raw : "active";
}

export default async function PerfumesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireCapability("catalog.view", { redirectToLogin: true });
  const canCreate = hasOpsCapability(session.user.role, "catalog.manage-commercials");
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const status = parseStatus(params.status);
  const sort = parseSort("perfumes", params.sort);

  const loaded = await safeDbQuery(async () => {
    const seriesOptions = await listActiveSeriesOptions();
    // An old or mistyped series link shows every series, and the filter says so.
    const series =
      params.series === "none" || seriesOptions.some(({ id }) => id === params.series)
        ? (params.series ?? "")
        : "";
    const result = await listProducts({ q, status, series, sort, page: parsePage(params.page) });
    return { seriesOptions, series, result };
  });
  const filters = {
    q: q || undefined,
    status: status === "active" ? undefined : status,
    series: loaded.data?.series || undefined,
  };
  const search = { ...filters, sort };
  if (loaded.data) {
    const { page, totalPages, total } = loaded.data.result;
    const lastPage = canonicalPage(page, totalPages, total);
    if (lastPage) redirect(paginationHref("/products", lastPage, search));
  }
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Perfumes"
        actions={
          canCreate ? (
            <Button label="New perfume" href="/products/new" variant="primary" />
          ) : undefined
        }
      />
      {loaded.error || !loaded.data ? (
        <DbUnavailableState message={loaded.error ?? undefined} />
      ) : (
        <>
          <PerfumeFilters
            // Going back or clearing changes the address, so the box follows it.
            key={q}
            q={q}
            status={status}
            series={loaded.data.series}
            sort={sort}
            seriesOptions={loaded.data.seriesOptions}
          />
          {loaded.data.result.items.length > 0 ? (
            <Card padding={0} className="overflow-hidden">
              <PerfumeTable
                rows={loaded.data.result.items}
                links={{ pathname: "/products", search: filters, sort }}
              />
              <PerfumeList rows={loaded.data.result.items} />
              <PaginationNav
                pathname="/products"
                page={loaded.data.result.page}
                totalPages={loaded.data.result.totalPages}
                total={loaded.data.result.total}
                search={search}
              />
            </Card>
          ) : hasFilters ? (
            <Card variant="muted">
              <EmptyState
                headingLevel={2}
                title="No perfumes match"
                description="Check the spelling, or clear the filters."
                actions={
                  <Button label="Clear filters" href="/products" variant="secondary" />
                }
              />
            </Card>
          ) : (
            <CatalogEmptyState canCreate={canCreate} />
          )}
        </>
      )}
    </VStack>
  );
}

function PerfumeTable({ rows, links }: { rows: ProductListItem[]; links: SortLinks }) {
  return (
    <div className="hidden md:block">
      <Table hasHover>
        <TableHeader>
          <TableRow isHeaderRow>
            <SortHeader links={links} sortKey="name" className="min-w-40">
              Perfume
            </SortHeader>
            <TableHeaderCell className="min-w-52">Sizes and prices</TableHeaderCell>
            <SortHeader links={links} sortKey="oil" first="descending" className="w-28 text-right">
              Oil left
            </SortHeader>
            <SortHeader links={links} sortKey="ready" first="descending" className="w-36 text-right">
              Ready bottles
            </SortHeader>
            <TableHeaderCell className="w-28">On website</TableHeaderCell>
            <TableHeaderCell className="w-28">Status</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <VStack gap={0.5}>
                  <Link
                    href={`/products/${row.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                  >
                    {row.name}
                  </Link>
                  <Text size="sm" color="secondary">
                    {row.seriesName ?? "No series"}
                  </Text>
                </VStack>
              </TableCell>
              <TableCell className="tabular-nums">{sizeWords(row)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {row.oilLeftMl === null ? "—" : formatVolume(row.oilLeftMl)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatQty(row.readyBottles)}
              </TableCell>
              <TableCell>{isOnWebsite(row) ? "Yes" : "No"}</TableCell>
              <TableCell>
                <StatusText status={statusWord("record", row.status)} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PerfumeList({ rows }: { rows: ProductListItem[] }) {
  return (
    <div className="md:hidden">
      <List hasDividers>
        {rows.map((row) => (
          <ListItem
            key={row.id}
            align="start"
            href={`/products/${row.id}`}
            label={<Text weight="medium">{row.name}</Text>}
            endContent={
              row.status === "archived" ? (
                <StatusText status={statusWord("record", row.status)} />
              ) : undefined
            }
            description={
              <VStack gap={0.5}>
                <Text size="sm" color="secondary">
                  {row.seriesName ?? "No series"}
                </Text>
                <Text size="sm" color="secondary" hasTabularNumbers>
                  {sizeWords(row)}
                </Text>
                <Text size="sm" color="secondary" hasTabularNumbers>
                  {[
                    row.oilLeftMl === null ? null : `${formatVolume(row.oilLeftMl)} oil`,
                    `${formatQty(row.readyBottles)} ready`,
                    isOnWebsite(row) ? "on website" : "not on website",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </VStack>
            }
          />
        ))}
      </List>
    </div>
  );
}

const isOnWebsite = (row: ProductListItem) => row.website?.state === "on_website";

/** "30 ml ₹480 · 50 ml ₹680"; sizes alone for staff, who do not see prices here. */
function sizeWords(row: ProductListItem): string {
  if (row.sizes.length === 0) return "No sizes";
  return row.sizes
    .map(({ sizeMl, retailCents }) =>
      retailCents === null ? `${sizeMl} ml` : `${sizeMl} ml ${formatInr(retailCents)}`,
    )
    .join(" · ");
}
