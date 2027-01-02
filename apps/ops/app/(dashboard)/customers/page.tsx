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
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { ListSearch } from "@/components/navigation/list-search";
import { SortHeader, type SortLinks } from "@/components/navigation/sort-header";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import { listCustomers, listWebsiteBuyers, searchCustomersAction } from "@/lib/customers";
import type { CustomerListRow } from "@/lib/customer-reads";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { readPrivateSearch } from "@/lib/private-search";
import { requireCapability } from "@/lib/session";
import { parseSort } from "@/lib/table-sort";
import { WebsiteBuyers } from "./website-buyers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers" };

const views = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
  { value: "website", label: "Website buyers" },
] as const;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string; sort?: string; page?: string }>;
}) {
  const session = await requireCapability("customers.view", { redirectToLogin: true });
  const canCreate = hasOpsCapability(session.user.role, "customers.create");
  const canSeeMoney = hasOpsCapability(session.user.role, "finance.view");
  const params = await searchParams;
  const search = await readPrivateSearch("customers", params.search);
  const shownViews = hasOpsCapability(session.user.role, "commerce.view")
    ? views
    : views.filter((view) => view.value !== "website");
  const status = shownViews.find((view) => view.value === params.status)?.value ?? "active";
  const sort = parseSort(status === "website" ? "websiteBuyers" : "customers", params.sort);
  const filters = {
    status: status === "active" ? undefined : status,
    search: search ? "1" : undefined,
  };
  const query = { ...filters, sort };
  const links = { pathname: "/customers", search: filters, sort };
  const page = parsePage(params.page);
  const result = await safeDbQuery(async () =>
    status === "website"
      ? {
          kind: "website" as const,
          ...(await listWebsiteBuyers({ search, sort: parseSort("websiteBuyers", sort), page })),
        }
      : {
          kind: "customers" as const,
          ...(await listCustomers({ search, status, sort: parseSort("customers", sort), page })),
        },
  );
  if (result.data) {
    const { page, totalPages, total } = result.data;
    const canonical = canonicalPage(page, totalPages, total);
    if (canonical) redirect(paginationHref("/customers", canonical, query));
  }
  const newCustomer = canCreate ? (
    <Button label="New customer" href="/customers/new" variant="primary" />
  ) : null;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Customers" actions={newCustomer} />
      <ListSearch
        pathname="/customers"
        label="Search customers"
        placeholder="Name, phone, email or city"
        value={search}
        filters={{ status: query.status, sort }}
        action={searchCustomersAction}
      />
      <FilterTabs
        label="Customers shown"
        value={status}
        tabs={shownViews.map((view) => ({
          ...view,
          href: paginationHref("/customers", 1, {
            status: view.value === "active" ? undefined : view.value,
            search: query.search,
            sort: (view.value === "website") === (status === "website") ? sort : undefined,
          }),
        }))}
      />

      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title={
              search
                ? `Nothing found for “${search}”`
                : status === "website"
                  ? "No website buyers yet"
                  : "No customers here"
            }
            description={
              search
                ? "Check the spelling, or search in another list."
                : status === "website"
                  ? "People appear here once they pay for an order on the website."
                  : status === "archived"
                    ? "Customers you archive move here."
                    : "Add one here, or type a new name while making a sale."
            }
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          {result.data.kind === "website" ? (
            <WebsiteBuyers buyers={result.data.items} links={links} />
          ) : (
            <CustomerRows
              rows={result.data.items}
              links={links}
              showArchived={status === "all"}
              canSeeMoney={canSeeMoney}
            />
          )}
          <PaginationNav
            pathname="/customers"
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            search={query}
          />
        </Card>
      )}
    </VStack>
  );
}

function CustomerRows({
  rows,
  links,
  showArchived,
  canSeeMoney,
}: {
  rows: readonly CustomerListRow[];
  links: SortLinks;
  /** Say who is archived, where both kinds are listed. */
  showArchived: boolean;
  canSeeMoney: boolean;
}) {
  return (
    <>
      <div className="hidden md:block">
        <Table hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <SortHeader links={links} sortKey="name">
                Name
              </SortHeader>
              <TableHeaderCell>Phone</TableHeaderCell>
              <SortHeader links={links} sortKey="city">
                City
              </SortHeader>
              <SortHeader links={links} sortKey="last" first="descending">
                Last bought
              </SortHeader>
              <SortHeader
                links={links}
                sortKey="invoices"
                first="descending"
                className="text-right"
              >
                Invoices
              </SortHeader>
              {canSeeMoney ? (
                <SortHeader
                  links={links}
                  sortKey="owed"
                  first="descending"
                  className="text-right"
                >
                  Left to pay
                </SortHeader>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((customer) => (
              <TableRow key={customer.id}>
                <TableCell>
                  <Link
                    href={`/customers/${customer.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                  >
                    {customer.name}
                  </Link>
                  {showArchived && customer.status === "archived" ? (
                    <Text color="secondary"> · Archived</Text>
                  ) : null}
                </TableCell>
                <TableCell>{customer.phone ?? "—"}</TableCell>
                <TableCell>{customer.city ?? "—"}</TableCell>
                <TableCell>
                  <Text color="secondary">
                    {customer.lastBoughtAt ? formatBusinessDate(customer.lastBoughtAt) : "Not yet"}
                  </Text>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatQty(customer.invoiceCount)}
                </TableCell>
                {canSeeMoney ? (
                  <TableCell className="text-right tabular-nums">
                    {formatInr(customer.owedCents ?? 0)}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <List hasDividers className="md:hidden">
        {rows.map((customer) => (
          <ListItem
            key={customer.id}
            href={`/customers/${customer.id}`}
            label={customer.name}
            description={
              <Text size="sm" color="secondary">
                {[customer.phone, customer.city].filter(Boolean).join(" · ") || "No phone saved"}
              </Text>
            }
            endContent={
              <Text size="sm" color="secondary">
                {customer.owedCents
                  ? `${formatInr(customer.owedCents)} left to pay`
                  : customer.lastBoughtAt
                    ? formatBusinessDate(customer.lastBoughtAt)
                    : "Not yet"}
              </Text>
            }
          />
        ))}
      </List>
    </>
  );
}
