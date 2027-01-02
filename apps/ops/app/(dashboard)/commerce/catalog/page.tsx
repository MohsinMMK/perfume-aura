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
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { ListSearch } from "@/components/navigation/list-search";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { listWebsitePerfumes } from "@/lib/commerce";
import { cleanSearch } from "@/lib/commerce-search";
import { parseWebsiteState, WEBSITE_STATES, type WebsitePerfumeRow } from "@/lib/commerce-website-state";
import { safeDbQuery } from "@/lib/db-safe";
import { canonicalPage, paginationHref } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";

export const metadata = { title: "Website perfumes" };
export const dynamic = "force-dynamic";

const CATALOG_PATH = "/commerce/catalog";

const sizesText = (sizes: readonly number[]) => (sizes.length > 0 ? `${sizes.join(", ")} ml` : "No sizes");
const missingText = (missing: readonly string[]) => missing.join(". ");

function PerfumeTable({ perfumes }: Readonly<{ perfumes: readonly WebsitePerfumeRow[] }>) {
  return (
    <Table>
      <TableHeader>
        <TableRow isHeaderRow>
          <TableHeaderCell>Perfume</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell>What is missing</TableHeaderCell>
          <TableHeaderCell>Sizes</TableHeaderCell>
        </TableRow>
      </TableHeader>
      <TableBody>
        {perfumes.map((perfume) => (
          <TableRow key={perfume.productId}>
            <TableCell>
              <VStack gap={0}>
                <Link
                  href={`${CATALOG_PATH}/${perfume.productId}`}
                  className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
                >
                  {perfume.name}
                </Link>
                {perfume.publicName ? <Text type="supporting">Website name: {perfume.publicName}</Text> : null}
              </VStack>
            </TableCell>
            <TableCell className="whitespace-nowrap"><StatusText label={perfume.label} tone={perfume.tone} /></TableCell>
            <TableCell>{perfume.missing.length > 0 ? missingText(perfume.missing) : "Nothing"}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{sizesText(perfume.sizes)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PerfumeList({ perfumes }: Readonly<{ perfumes: readonly WebsitePerfumeRow[] }>) {
  return (
    <List hasDividers>
      {perfumes.map((perfume) => (
        <ListItem
          key={perfume.productId}
          href={`${CATALOG_PATH}/${perfume.productId}`}
          label={perfume.name}
          description={(
            <VStack gap={0.5}>
              <StatusText label={perfume.label} tone={perfume.tone} />
              {perfume.missing.length > 0 ? <Text type="supporting">{missingText(perfume.missing)}</Text> : null}
            </VStack>
          )}
        />
      ))}
    </List>
  );
}

export default async function WebsitePerfumesPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ q?: string; state?: string; page?: string }> }>) {
  await requireCapability("catalog.manage-commercials", { redirectToLogin: true });
  const params = await searchParams;
  const search = cleanSearch(params.q);
  const state = parseWebsiteState(params.state);
  const filters = { q: search || undefined, state };
  const result = await safeDbQuery(() => listWebsitePerfumes({ search, state: params.state, page: params.page }));
  const canonical = result.data ? canonicalPage(result.data.page, result.data.totalPages, result.data.total) : null;
  if (canonical) redirect(paginationHref(CATALOG_PATH, canonical, filters));
  const isFiltered = Boolean(search || state);

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Website perfumes"
        description="The public website still shows its own fixed list of 114 perfumes. What you change here appears there once the website is switched to this list."
      />
      <VStack gap={4}>
        <ListSearch pathname={CATALOG_PATH} label="Find a perfume" value={search} filters={{ state }} />
        <FilterTabs
          label="Website status"
          value={state ?? "all"}
          tabs={[
            ...WEBSITE_STATES.map((value) => ({
              value,
              label: statusWord("website", value).label,
              href: paginationHref(CATALOG_PATH, 1, { ...filters, state: value }),
            })),
            { value: "all", label: "All", href: paginationHref(CATALOG_PATH, 1, { q: filters.q }) },
          ]}
        />
      </VStack>
      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title={isFiltered ? "No perfumes here" : "No perfumes yet"}
            description={isFiltered ? "Try another name, or look at all perfumes." : "Add a perfume first. Then you can prepare it for the website."}
            actions={isFiltered
              ? <Button label="Show all perfumes" href={CATALOG_PATH} variant="secondary" />
              : <Button label="Add perfume" href="/products/new" variant="primary" />}
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <div className="hidden md:block"><PerfumeTable perfumes={result.data.items} /></div>
          <div className="md:hidden"><PerfumeList perfumes={result.data.items} /></div>
          <PaginationNav pathname={CATALOG_PATH} page={result.data.page} totalPages={result.data.totalPages} total={result.data.total} search={filters} />
        </Card>
      )}
    </VStack>
  );
}
