import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { DbUnavailableState } from "@/components/db-empty-state";
import { AddInvoiceItem } from "@/components/invoices/add-line-form";
import {
  CancelInvoiceButton,
  HandOverButton,
  IssueInvoiceButton,
  RemoveLineButton,
} from "@/components/invoices/invoice-actions";
import { InvoiceShareActions } from "@/components/invoices/invoice-share-actions";
import { ReceiveReturn } from "@/components/invoices/receive-return-form";
import { RecordPayment } from "@/components/invoices/record-payment-form";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import { safeDbQuery } from "@/lib/db-safe";
import { invoiceProgress } from "@/lib/invoice-next-step";
import { createInvoiceWhatsAppUrl } from "@/lib/invoice-sharing";
import { getInvoice } from "@/lib/invoices";
import { formatInr, formatQty } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { canonicalPage, paginationHref, parsePage } from "@/lib/pagination";
import { listPayments } from "@/lib/payments";
import { listActiveVariantsForSelect } from "@/lib/products";
import { requireRouteId } from "@/lib/route-id";
import { requireCapability } from "@/lib/session";
import { PAYMENT_METHOD_WORDS, statusWord } from "@/lib/status-words";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice" };

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const session = await requireCapability("invoices.view", {
    redirectToLogin: true,
  });
  const canDraft = hasOpsCapability(session.user.role, "invoices.draft");
  const canIssue = hasOpsCapability(session.user.role, "invoices.issue");
  const canFulfill = hasOpsCapability(session.user.role, "invoices.fulfill");
  const canVoid = hasOpsCapability(session.user.role, "invoices.void");
  const canRecordPayment = hasOpsCapability(
    session.user.role,
    "payments.record",
  );
  const canReceiveReturns = hasOpsCapability(session.user.role, "stock.adjust");
  const id = requireRouteId((await params).id);
  const resolvedSearch = await searchParams;
  const paymentsPage = parsePage(resolvedSearch.paymentsPage);
  const preservedSearch = { ...resolvedSearch };
  delete preservedSearch.paymentsPage;
  const [invResult, variantsResult, paymentsResult] = await Promise.all([
    safeDbQuery(() => getInvoice(id)),
    canDraft
      ? safeDbQuery(() => listActiveVariantsForSelect())
      : Promise.resolve({ data: [], error: null }),
    canRecordPayment
      ? safeDbQuery(() => listPayments({ invoiceId: id, page: paymentsPage }))
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (invResult.error) {
    return <DbUnavailableState message={invResult.error} />;
  }
  if (!invResult.data) notFound();

  const inv = invResult.data;
  if (paymentsResult.data) {
    const canonical = canonicalPage(
      paymentsResult.data.page,
      paymentsResult.data.totalPages,
      paymentsResult.data.total,
    );
    if (canonical) {
      redirect(
        paginationHref(
          `/invoices/${id}`,
          canonical,
          preservedSearch,
          "paymentsPage",
        ),
      );
    }
  }
  const variants = (variantsResult.data ?? []).map((v) => ({
    id: v.id,
    label: v.label,
    retailRupees: v.retailCents / 100,
  }));
  const paymentRows = paymentsResult.data?.items ?? [];
  const whatsappUrl =
    inv.number && inv.customerPhone
      ? createInvoiceWhatsAppUrl({
          invoiceNumber: inv.number,
          customerName: inv.customerName,
          customerPhone: inv.customerPhone,
          total: formatInr(inv.totalCents),
          balance: formatInr(inv.balanceCents),
          items: inv.lines.map(
            (line) => `${line.description} × ${formatQty(line.quantity)}`,
          ),
        })
      : null;

  const isDraft = inv.status === "draft";
  const isOpen = inv.status === "issued" || inv.status === "paid";
  const canEditItems = isDraft && canDraft;
  const progress = invoiceProgress(inv, { takePayment: canRecordPayment });
  const returnable = inv.lines
    .filter((line) => line.variantId && line.quantityFulfilled - line.quantityReturned > 0)
    .map((line) => ({
      id: line.id,
      description: line.description,
      quantityReturnable: line.quantityFulfilled - line.quantityReturned,
    }));
  const hasReturns = inv.lines.some((line) => line.quantityReturned > 0);
  const totals = [
    ...(inv.taxCents > 0
      ? [
          { label: "Before tax", cents: inv.subtotalCents },
          { label: "Tax", cents: inv.taxCents },
        ]
      : []),
    { label: "Total", cents: inv.totalCents },
    ...(isOpen
      ? [
          { label: "Paid", cents: inv.amountPaidCents },
          { label: "Left to pay", cents: inv.balanceCents },
        ]
      : []),
  ];
  const addItem = (
    <AddInvoiceItem
      invoiceId={inv.id}
      variants={variants}
      isPrimary={progress.next === "add_item"}
    />
  );

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        title={inv.number ?? "Draft invoice"}
        status={<StatusText status={statusWord("invoice", inv.status)} />}
        description={progress.words}
        breadcrumbs={<PageBreadcrumbs items={[
          { label: "Invoices", href: "/invoices" },
          { label: inv.number ?? "Draft invoice" },
        ]} />}
        actions={
          <>
            {inv.status === "issued" && progress.canCancel && canVoid ? (
              <CancelInvoiceButton invoiceId={inv.id} />
            ) : null}
            {isOpen && canReceiveReturns && returnable.length > 0 ? (
              <ReceiveReturn invoiceId={inv.id} lines={returnable} />
            ) : null}
            {isOpen && canFulfill && progress.toHandOver > 0 ? (
              <HandOverButton
                invoiceId={inv.id}
                bottles={progress.toHandOver}
                isPrimary={progress.next === "hand_over"}
              />
            ) : null}
            {inv.status === "issued" && canRecordPayment && inv.balanceCents > 0 ? (
              <RecordPayment
                invoiceId={inv.id}
                balanceCents={inv.balanceCents}
                isPrimary={progress.next === "take_payment"}
              />
            ) : null}
            {isDraft ? (
              <Button
                label="Print draft"
                href={`/invoices/${inv.id}/print`}
                target="_blank"
                variant="ghost"
              />
            ) : null}
            {isDraft && canIssue && inv.lines.length > 0 ? (
              <IssueInvoiceButton invoiceId={inv.id} />
            ) : null}
          </>
        }
      />

      <SectionCard title="Details" padded>
        <MetadataList columns="multi">
          <MetadataListItem label="Customer">
            <Link
              href={`/customers/${inv.customerId}`}
              className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
            >
              {inv.customerName}
            </Link>
          </MetadataListItem>
          {inv.customerPhone ? (
            <MetadataListItem label="Phone">{inv.customerPhone}</MetadataListItem>
          ) : null}
          <MetadataListItem label={inv.issueDate ? "Issued" : "Started"}>
            {formatBusinessDate(inv.issueDate ?? inv.createdAt)}
          </MetadataListItem>
          {inv.dueDate ? (
            <MetadataListItem label="Due">{formatBusinessDate(inv.dueDate)}</MetadataListItem>
          ) : null}
          {isOpen && progress.bottles > 0 ? (
            <MetadataListItem label="Handed over">
              {`${formatQty(progress.handedOver)} of ${formatQty(progress.bottles)} ${progress.bottles === 1 ? "bottle" : "bottles"}`}
            </MetadataListItem>
          ) : null}
          {inv.notes ? (
            <MetadataListItem label="Note">
              <span className="whitespace-pre-wrap">{inv.notes}</span>
            </MetadataListItem>
          ) : null}
        </MetadataList>
      </SectionCard>

      <SectionCard title="Items" actions={canEditItems ? addItem : undefined}>
        {inv.lines.length === 0 ? (
          <EmptyState
            title="No items yet"
            description="Add the bottles this customer is buying."
          />
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow isHeaderRow>
                    <TableHeaderCell>Item</TableHeaderCell>
                    <TableHeaderCell className="text-right">Quantity</TableHeaderCell>
                    <TableHeaderCell className="text-right">Price each</TableHeaderCell>
                    {isOpen ? (
                      <TableHeaderCell className="text-right">Handed over</TableHeaderCell>
                    ) : null}
                    {hasReturns ? (
                      <TableHeaderCell className="text-right">Came back</TableHeaderCell>
                    ) : null}
                    <TableHeaderCell className="text-right">Amount</TableHeaderCell>
                    {canEditItems ? (
                      <TableHeaderCell>
                        <span className="sr-only">Remove</span>
                      </TableHeaderCell>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inv.lines.map((line) => (
                    <TableRow key={line.id}>
                      <TableCell>{line.description}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatQty(line.quantity)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatInr(line.unitPriceCents)}
                      </TableCell>
                      {isOpen ? (
                        <TableCell className="text-right tabular-nums">
                          {line.variantId ? formatQty(line.quantityFulfilled) : "—"}
                        </TableCell>
                      ) : null}
                      {hasReturns ? (
                        <TableCell className="text-right tabular-nums">
                          {formatQty(line.quantityReturned)}
                        </TableCell>
                      ) : null}
                      <TableCell className="text-right tabular-nums">
                        {formatInr(line.lineTotalCents)}
                      </TableCell>
                      {canEditItems ? (
                        <TableCell className="text-right">
                          <RemoveLineButton
                            invoiceId={inv.id}
                            lineId={line.id}
                            description={line.description}
                          />
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  {totals.map((total) => (
                    <TableRow key={total.label}>
                      <TableCell
                        colSpan={3 + (isOpen ? 1 : 0) + (hasReturns ? 1 : 0)}
                        className="text-right"
                      >
                        {total.label}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatInr(total.cents)}
                      </TableCell>
                      {canEditItems ? <TableCell /> : null}
                    </TableRow>
                  ))}
                </TableFooter>
              </Table>
            </div>
            <VStack gap={0} className="md:hidden">
              <List hasDividers>
                {inv.lines.map((line) => (
                  <ListItem
                    key={line.id}
                    align="start"
                    label={<Text>{line.description}</Text>}
                    description={
                      <Text size="sm" color="secondary" hasTabularNumbers>
                        {formatQty(line.quantity)} × {formatInr(line.unitPriceCents)}
                        {isOpen && line.variantId
                          ? ` · ${formatQty(line.quantityFulfilled)} handed over`
                          : ""}
                        {line.quantityReturned > 0
                          ? ` · ${formatQty(line.quantityReturned)} came back`
                          : ""}
                      </Text>
                    }
                    endContent={
                      <VStack gap={1} align="end">
                        <Text hasTabularNumbers>{formatInr(line.lineTotalCents)}</Text>
                        {canEditItems ? (
                          <RemoveLineButton
                            invoiceId={inv.id}
                            lineId={line.id}
                            description={line.description}
                          />
                        ) : null}
                      </VStack>
                    }
                  />
                ))}
              </List>
              <dl className="grid grid-cols-[1fr_auto] gap-2 border-t border-border p-4">
                {totals.map((total) => (
                  <div key={total.label} className="contents">
                    <dt className="text-secondary">{total.label}</dt>
                    <dd className="text-right font-medium tabular-nums">
                      {formatInr(total.cents)}
                    </dd>
                  </div>
                ))}
              </dl>
            </VStack>
          </>
        )}
      </SectionCard>

      {isOpen ? (
        <SectionCard
          title="Send to customer"
          description={
            whatsappUrl
              ? "Save the PDF first, then attach it to the WhatsApp message."
              : "Add a phone number to this customer to send it on WhatsApp."
          }
          padded
        >
          <InvoiceShareActions invoiceId={inv.id} whatsappUrl={whatsappUrl} />
        </SectionCard>
      ) : null}

      {paymentsResult.error ? <DbUnavailableState message={paymentsResult.error} /> : null}
      {paymentRows.length > 0 && paymentsResult.data ? (
        <SectionCard title="Payments">
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Date</TableHeaderCell>
                  <TableHeaderCell>Paid by</TableHeaderCell>
                  <TableHeaderCell>Note</TableHeaderCell>
                  <TableHeaderCell className="text-right">Amount</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paymentRows.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell>{formatBusinessDate(payment.paidAt)}</TableCell>
                    <TableCell>{PAYMENT_METHOD_WORDS[payment.method]}</TableCell>
                    <TableCell>
                      <Text color="secondary">
                        {[payment.reference, payment.note].filter(Boolean).join(" · ") || "—"}
                      </Text>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(payment.amountCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <List hasDividers className="md:hidden">
            {paymentRows.map((payment) => (
              <ListItem
                key={payment.id}
                label={PAYMENT_METHOD_WORDS[payment.method]}
                description={
                  <Text size="sm" color="secondary">
                    {[formatBusinessDate(payment.paidAt), payment.reference, payment.note]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                }
                endContent={
                  <Text hasTabularNumbers>{formatInr(payment.amountCents)}</Text>
                }
              />
            ))}
          </List>
          <PaginationNav
            pathname={`/invoices/${id}`}
            page={paymentsResult.data.page}
            totalPages={paymentsResult.data.totalPages}
            total={paymentsResult.data.total}
            search={preservedSearch}
            pageParam="paymentsPage"
          />
        </SectionCard>
      ) : null}
    </VStack>
  );
}
