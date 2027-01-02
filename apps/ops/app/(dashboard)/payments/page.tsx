import Link from "next/link";
import { redirect } from "next/navigation";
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
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { FilterTabs } from "@/components/navigation/filter-tabs";
import { SortHeader } from "@/components/navigation/sort-header";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { getCashCollectedThisMonthCents, listPayments } from "@/lib/payments";
import { requireCapability } from "@/lib/session";
import { parseSort } from "@/lib/table-sort";
import { PAYMENT_METHOD_WORDS } from "@/lib/status-words";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments received" };

type PaymentMethod = keyof typeof PAYMENT_METHOD_WORDS;
const methods = Object.keys(PAYMENT_METHOD_WORDS) as PaymentMethod[];

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ method?: string; sort?: string; page?: string }>;
}) {
  const session = await requireCapability("payments.record", { redirectToLogin: true });
  const canSeeTotals = hasOpsCapability(session.user.role, "finance.view");
  const canSeeOrders = hasOpsCapability(session.user.role, "commerce.view");
  const params = await searchParams;
  const method = methods.find((value) => value === params.method);
  const sort = parseSort("payments", params.sort);
  const links = { pathname: "/payments", search: { method }, sort };
  const [result, month] = await Promise.all([
    safeDbQuery(() => listPayments({ method, sort, page: parsePage(params.page) })),
    canSeeTotals
      ? safeDbQuery(() => getCashCollectedThisMonthCents())
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (result.data) {
    const { page, totalPages, total } = result.data;
    const canonical = canonicalPage(page, totalPages, total);
    if (canonical) redirect(paginationHref("/payments", canonical, { method, sort }));
  }

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Payments received"
        description={
          <>
            Money paid on invoices. Website payments are under{" "}
            {canSeeOrders ? (
              <Link
                href="/commerce/orders"
                className="text-primary underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
              >
                Online orders
              </Link>
            ) : (
              "Online orders"
            )}
            .
          </>
        }
      />
      {month.error ? <DbUnavailableState message={month.error} /> : null}
      {month.data !== null ? (
        <StatGrid>
          <StatTile label="Received this month" value={formatInr(month.data)} hint="All ways of paying" />
        </StatGrid>
      ) : null}
      <FilterTabs
        label="Paid by"
        value={method ?? "all"}
        tabs={[
          { value: "all", label: "All", href: paginationHref("/payments", 1, { sort }) },
          ...methods.map((value) => ({
            value,
            label: PAYMENT_METHOD_WORDS[value],
            href: paginationHref("/payments", 1, { method: value, sort }),
          })),
        ]}
      />

      {result.error || !result.data ? (
        <DbUnavailableState message={result.error ?? undefined} />
      ) : result.data.items.length === 0 ? (
        <Card variant="muted">
          <EmptyState
            headingLevel={2}
            title="No payments here"
            description="Open an unpaid invoice and choose Record payment."
          />
        </Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <SortHeader links={links} sortKey="date" first="descending">
                    Date
                  </SortHeader>
                  <SortHeader links={links} sortKey="customer">
                    Customer
                  </SortHeader>
                  <TableHeaderCell>Invoice</TableHeaderCell>
                  <TableHeaderCell>Paid by</TableHeaderCell>
                  <SortHeader
                    links={links}
                    sortKey="amount"
                    first="descending"
                    className="text-right"
                  >
                    Amount
                  </SortHeader>
                  <TableHeaderCell>Note</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.data.items.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell>{formatBusinessDate(payment.paidAt)}</TableCell>
                    <TableCell>{payment.customerName ?? "—"}</TableCell>
                    <TableCell>
                      <Link
                        href={`/invoices/${payment.invoiceId}`}
                        className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                      >
                        {payment.invoiceNumber ?? "Invoice"}
                      </Link>
                    </TableCell>
                    <TableCell>{PAYMENT_METHOD_WORDS[payment.method]}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatInr(payment.amountCents)}
                    </TableCell>
                    <TableCell>
                      <Text color="secondary">
                        {[payment.reference, payment.note].filter(Boolean).join(" · ") || "—"}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <List hasDividers className="md:hidden">
            {result.data.items.map((payment) => (
              <ListItem
                key={payment.id}
                href={`/invoices/${payment.invoiceId}`}
                label={payment.customerName ?? payment.invoiceNumber ?? "Invoice"}
                description={
                  <Text size="sm" color="secondary">
                    {[
                      payment.invoiceNumber,
                      formatBusinessDate(payment.paidAt),
                      PAYMENT_METHOD_WORDS[payment.method],
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                }
                endContent={
                  <Text weight="semibold" hasTabularNumbers>
                    {formatInr(payment.amountCents)}
                  </Text>
                }
              />
            ))}
          </List>
          <PaginationNav
            pathname="/payments"
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            search={{ method, sort }}
          />
        </Card>
      )}
    </VStack>
  );
}
