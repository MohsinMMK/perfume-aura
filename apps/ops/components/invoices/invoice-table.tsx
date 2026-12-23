import Link from "next/link";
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
import { SortHeader, type SortLinks } from "@/components/navigation/sort-header";
import { StatusText } from "@/components/astryx/status-text";
import { formatBusinessDate } from "@/lib/business-date";
import type { InvoiceListItem, UnpaidInvoiceItem } from "@/lib/invoice-reads";
import { formatInr } from "@/lib/money";
import { statusWord } from "@/lib/status-words";

/** A draft has no issue date yet, so it shows the day it was started. */
function invoiceDate(invoice: InvoiceListItem) {
  return formatBusinessDate(invoice.issueDate ?? invoice.createdAt);
}

/** Nobody owes a draft or a cancelled invoice, whatever its total says. */
function leftToPay(invoice: InvoiceListItem) {
  return invoice.status === "void" || invoice.status === "draft"
    ? "—"
    : formatInr(invoice.balanceCents);
}

function lateWords(days: number) {
  if (days === 0) return "Not late";
  return `${days} ${days === 1 ? "day" : "days"} late`;
}

function InvoiceLink({ invoice }: { invoice: InvoiceListItem }) {
  return (
    <Link
      href={`/invoices/${invoice.id}`}
      className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
    >
      {invoice.number ?? "Draft"}
    </Link>
  );
}

/** Every invoice list outside the unpaid page; a customer's own page hides the name. */
export function InvoiceTable({
  invoices,
  showCustomer = true,
  links,
}: {
  invoices: readonly InvoiceListItem[];
  showCustomer?: boolean;
  /** Given only where the whole list can be ordered. */
  links?: SortLinks;
}) {
  return (
    <>
      <div className="hidden md:block">
        <Table hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <SortHeader links={links} sortKey="number" first="descending">
                Invoice
              </SortHeader>
              {showCustomer ? (
                <SortHeader links={links} sortKey="customer">
                  Customer
                </SortHeader>
              ) : null}
              <SortHeader links={links} sortKey="date" first="descending">
                Date
              </SortHeader>
              <SortHeader links={links} sortKey="total" first="descending" className="text-right">
                Total
              </SortHeader>
              <SortHeader links={links} sortKey="paid" first="descending" className="text-right">
                Paid
              </SortHeader>
              <SortHeader links={links} sortKey="left" first="descending" className="text-right">
                Left to pay
              </SortHeader>
              <TableHeaderCell>Status</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((invoice) => (
              <TableRow key={invoice.id}>
                <TableCell>
                  <InvoiceLink invoice={invoice} />
                </TableCell>
                {showCustomer ? <TableCell>{invoice.customerName}</TableCell> : null}
                <TableCell>
                  <Text color="secondary">{invoiceDate(invoice)}</Text>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatInr(invoice.totalCents)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatInr(invoice.amountPaidCents)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{leftToPay(invoice)}</TableCell>
                <TableCell>
                  <StatusText status={statusWord("invoice", invoice.status)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <List hasDividers className="md:hidden">
        {invoices.map((invoice) => (
          <ListItem
            key={invoice.id}
            href={`/invoices/${invoice.id}`}
            label={showCustomer ? invoice.customerName : (invoice.number ?? "Draft")}
            description={
              <Text size="sm" color="secondary">
                {showCustomer ? `${invoice.number ?? "Draft"} · ` : ""}
                {invoiceDate(invoice)}
              </Text>
            }
            endContent={
              <VStack gap={1} align="end">
                <Text weight="semibold" hasTabularNumbers>
                  {formatInr(invoice.totalCents)}
                </Text>
                <StatusText status={statusWord("invoice", invoice.status)} />
              </VStack>
            }
          />
        ))}
      </List>
    </>
  );
}

/** Who owes what, and for how long. */
export function UnpaidInvoiceTable({
  invoices,
  links,
}: {
  invoices: readonly UnpaidInvoiceItem[];
  links: SortLinks;
}) {
  return (
    <>
      <div className="hidden md:block">
        <Table hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <SortHeader links={links} sortKey="customer">
                Customer
              </SortHeader>
              <TableHeaderCell>Invoice</TableHeaderCell>
              <SortHeader links={links} sortKey="due">
                Due
              </SortHeader>
              <TableHeaderCell className="text-right">Late</TableHeaderCell>
              <SortHeader links={links} sortKey="total" first="descending" className="text-right">
                Total
              </SortHeader>
              <SortHeader links={links} sortKey="left" first="descending" className="text-right">
                Left to pay
              </SortHeader>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((invoice) => (
              <TableRow key={invoice.id}>
                <TableCell>
                  <Link
                    href={`/customers/${invoice.customerId}`}
                    className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                  >
                    {invoice.customerName}
                  </Link>
                </TableCell>
                <TableCell>
                  <InvoiceLink invoice={invoice} />
                </TableCell>
                <TableCell>
                  <Text color="secondary">{formatBusinessDate(invoice.dueDate)}</Text>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {lateWords(invoice.daysLate)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatInr(invoice.totalCents)}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {formatInr(invoice.balanceCents)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <List hasDividers className="md:hidden">
        {invoices.map((invoice) => (
          <ListItem
            key={invoice.id}
            href={`/invoices/${invoice.id}`}
            label={invoice.customerName}
            description={
              <Text size="sm" color="secondary">
                {invoice.number ?? "Invoice"} · due {formatBusinessDate(invoice.dueDate)}
              </Text>
            }
            endContent={
              <VStack gap={1} align="end">
                <Text weight="semibold" hasTabularNumbers>
                  {formatInr(invoice.balanceCents)}
                </Text>
                <Text size="sm" color="secondary">
                  {lateWords(invoice.daysLate)}
                </Text>
              </VStack>
            }
          />
        ))}
      </List>
    </>
  );
}
