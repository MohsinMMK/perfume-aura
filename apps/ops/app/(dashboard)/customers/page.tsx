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
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import { listCustomers, searchCustomersAction } from "@/lib/customers";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { readPrivateSearch } from "@/lib/private-search";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const views = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
] as const;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string; page?: string }>;
}) {
  const session = await requireCapability("customers.view", { redirectToLogin: true });
  const canCreate = hasOpsCapability(session.user.role, "customers.create");
  const canSeeMoney = hasOpsCapability(session.user.role, "finance.view");
  const params = await searchParams;
  const search = await readPrivateSearch("customers", params.search);
  const status = views.find((view) => view.value === params.status)?.value ?? "active";
  const query = {
    status: status === "active" ? undefined : status,
    search: search ? "1" : undefined,
  };
  const result = await safeDbQuery(() =>
    listCustomers({ search, status, page: parsePage(params.page) }),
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
        filters={{ status: query.status }}
        action={searchCustomersAction}
      />
      <FilterTabs
        label="Customers shown"
        value={status}
        tabs={views.map((view) => ({
          ...view,
          href: paginationHref("/customers", 1, {
            status: view.value === "active" ? undefined : view.value,
            search: query.search,
          }),
        }))}
      />

      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            title={search ? `Nothing found for “${search}”` : "No customers here"}
            description={
              search
                ? "Check the spelling, or search in All."
                : status === "archived"
                  ? "Customers you archive move here."
                  : "Add one here, or type a new name while making a sale."
            }
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Name</TableHeaderCell>
                  <TableHeaderCell>Phone</TableHeaderCell>
                  <TableHeaderCell>City</TableHeaderCell>
                  <TableHeaderCell>Last bought</TableHeaderCell>
                  <TableHeaderCell className="text-right">Invoices</TableHeaderCell>
                  {canSeeMoney ? (
                    <TableHeaderCell className="text-right">Left to pay</TableHeaderCell>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.data.items.map((customer) => (
                  <TableRow key={customer.id}>
                    <TableCell>
                      <Link
                        href={`/customers/${customer.id}`}
                        className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                      >
                        {customer.name}
                      </Link>
                      {status === "all" && customer.status === "archived" ? (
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
            {result.data.items.map((customer) => (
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
