import { redirect } from "next/navigation";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { VStack } from "@astryxdesign/core/VStack";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { UnpaidInvoiceTable } from "@/components/invoices/invoice-table";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { safeDbQuery } from "@/lib/db-safe";
import { getUnpaidTotals, listUnpaidInvoices } from "@/lib/invoices";
import { formatInr, formatQty } from "@/lib/money";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { parseSort } from "@/lib/table-sort";

export const dynamic = "force-dynamic";
export const metadata = { title: "Unpaid invoices" };

export default async function UnpaidInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; page?: string }>;
}) {
  await requireCapability("finance.view", { redirectToLogin: true });
  const params = await searchParams;
  const page = parsePage(params.page);
  const sort = parseSort("unpaid", params.sort);
  const [list, totals] = await Promise.all([
    safeDbQuery(() => listUnpaidInvoices({ page, sort })),
    safeDbQuery(() => getUnpaidTotals()),
  ]);
  if (list.data) {
    const canonical = canonicalPage(list.data.page, list.data.totalPages, list.data.total);
    if (canonical) redirect(paginationHref("/invoices/ar", canonical, { sort }));
  }

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Unpaid invoices"
        description="An invoice with no due date counts as due the day it was issued."
      />
      {list.error || totals.error || !list.data || !totals.data ? (
        <DbUnavailableState message={list.error ?? totals.error ?? undefined} />
      ) : list.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title="Nobody owes you money"
            description="An invoice shows here from the day it is issued until it is paid in full."
          />
        </Card>
      ) : (
        <>
          <StatGrid>
            <StatTile label="Left to pay" value={formatInr(totals.data.totalCents)} />
            <StatTile label="Unpaid invoices" value={formatQty(totals.data.invoiceCount)} />
            <StatTile label="Customers who owe" value={formatQty(totals.data.customerCount)} />
          </StatGrid>
          <Card padding={0} className="overflow-hidden">
            <UnpaidInvoiceTable
              invoices={list.data.items}
              links={{ pathname: "/invoices/ar", search: {}, sort }}
            />
            <PaginationNav
              pathname="/invoices/ar"
              page={list.data.page}
              totalPages={list.data.totalPages}
              total={list.data.total}
              search={{ sort }}
            />
          </Card>
        </>
      )}
    </VStack>
  );
}
