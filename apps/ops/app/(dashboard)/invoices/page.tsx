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
  normalizeSearch,
  parseInvoiceFilter,
  type InvoiceFilter,
} from "@/lib/invoice-filters";
import { listInvoices } from "@/lib/invoices";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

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
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const session = await requireCapability("invoices.view", { redirectToLogin: true });
  const canDraft = hasOpsCapability(session.user.role, "invoices.draft");
  const canSell = hasOpsCapability(session.user.role, "sales.complete");
  const params = await searchParams;
  const filter = parseInvoiceFilter(params.status);
  const search = normalizeSearch(params.q);
  const query = {
    status: filter === "all" ? undefined : filter,
    q: search || undefined,
  };
  const result = await safeDbQuery(() =>
    listInvoices({ filter, search, page: parsePage(params.page) }),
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
        filters={{ status: query.status }}
      />
      <FilterTabs
        label="Invoice status"
        value={filter}
        tabs={INVOICE_FILTERS.map((value) => ({
          value,
          label: filterWords[value],
          href: paginationHref("/invoices", 1, {
            status: value === "all" ? undefined : value,
            q: query.q,
          }),
        }))}
      />
      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            title={search ? `Nothing found for “${search}”` : "No invoices here"}
            description={
              search ? "Check the spelling, or search in All." : emptyWords[filter]
            }
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <InvoiceTable invoices={result.data.items} />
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
