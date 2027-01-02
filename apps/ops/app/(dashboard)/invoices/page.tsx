import { redirect } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { VStack } from "@astryxdesign/core/VStack";
import { DbUnavailableState } from "@/components/db-empty-state";
import { InvoiceTable } from "@/components/invoices/invoice-table";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { ListSearch } from "@/components/navigation/list-search";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { safeDbQuery } from "@/lib/db-safe";
import {
  INVOICE_FILTERS,
  parseInvoiceFilter,
  type InvoiceFilter,
} from "@/lib/invoice-filters";
import { listInvoices, searchInvoicesAction } from "@/lib/invoices";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { readPrivateSearch } from "@/lib/private-search";
import { requireCapability } from "@/lib/session";
import { parseSort } from "@/lib/table-sort";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoices" };

const filterWords: Readonly<Record<InvoiceFilter, string>> = {
  all: "All",
  unpaid: "Unpaid",
  paid: "Paid",
  draft: "Draft",
  cancelled: "Cancelled",
};

const emptyWords: Readonly<Record<InvoiceFilter, string>> = {
  all: "Make a sale and its invoice appears here.",
  unpaid: "Nobody owes you money on an invoice.",
  paid: "An invoice moves here once it is paid in full.",
  draft: "A draft is an invoice you have started but not issued.",
  cancelled: "Cancelled invoices stay here for your records.",
};

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; search?: string; sort?: string; page?: string }>;
}) {
  const session = await requireCapability("invoices.view", { redirectToLogin: true });
  const canDraft = hasOpsCapability(session.user.role, "invoices.draft");
  const canSell = hasOpsCapability(session.user.role, "sales.complete");
  const params = await searchParams;
  const filter = parseInvoiceFilter(params.status);
  const search = await readPrivateSearch("invoices", params.search);
  const sort = parseSort("invoices", params.sort);
  const filters = {
    status: filter === "all" ? undefined : filter,
    search: search ? "1" : undefined,
  };
  const query = { ...filters, sort };
  const result = await safeDbQuery(() =>
    listInvoices({ filter, search, sort, page: parsePage(params.page) }),
  );
  if (result.data) {
    const { page, totalPages, total } = result.data;
    const canonical = canonicalPage(page, totalPages, total);
    if (canonical) redirect(paginationHref("/invoices", canonical, query));
  }

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Invoices"
        actions={
          <>
            {canDraft ? (
              <Button label="New draft" href="/invoices/new" variant="secondary" />
            ) : null}
            {canSell ? <Button label="New sale" href="/sales/new" variant="primary" /> : null}
          </>
        }
      />
      <ListSearch
        pathname="/invoices"
        label="Search invoices"
        placeholder="Invoice number, customer or phone"
        value={search}
        filters={{ status: query.status, sort }}
        action={searchInvoicesAction}
      />
      <FilterTabs
        label="Invoice status"
        value={filter}
        tabs={INVOICE_FILTERS.map((value) => ({
          value,
          label: filterWords[value],
          href: paginationHref("/invoices", 1, {
            status: value === "all" ? undefined : value,
            search: query.search,
            sort,
          }),
        }))}
      />
      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title={search ? `Nothing found for “${search}”` : "No invoices here"}
            description={
              search ? "Check the spelling, or search in All." : emptyWords[filter]
            }
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <InvoiceTable
            invoices={result.data.items}
            links={{ pathname: "/invoices", search: filters, sort }}
          />
          <PaginationNav
            pathname="/invoices"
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
