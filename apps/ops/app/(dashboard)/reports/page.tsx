import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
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
import { SectionCard } from "@/components/astryx/section-card";
import { StatGrid, StatTile } from "@/components/astryx/stat-tile";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageHeader } from "@/components/page-header";
import { PeriodTabs } from "@/components/reports/period-tabs";
import { SalesByChannelCard } from "@/components/reports/sales-by-channel";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr, formatQty } from "@/lib/money";
import { parseReportPeriod } from "@/lib/report-period";
import { getOperationsReport, type OperationsReport } from "@/lib/reports";
import { requireCapability } from "@/lib/session";
import { PAYMENT_METHOD_WORDS } from "@/lib/status-words";
import { formatKgBottles, formatVolume } from "@/lib/volume";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

const NUMBER = "text-right tabular-nums";
const LINK = "font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  await requireCapability("finance.view", { redirectToLogin: true });
  const days = parseReportPeriod((await searchParams).days);
  const { data: report, error } = await safeDbQuery(() => getOperationsReport(days));

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Reports" />
      <PeriodTabs pathname="/reports" days={days} range={report ?? undefined} />
      {error || !report ? (
        <DbUnavailableState message={error ?? undefined} />
      ) : (
        <>
          <StatGrid>
            <StatTile
              label="Sales"
              value={formatInr(report.sales.total.salesCents)}
              hint="Shop and website, before refunds"
            />
            <StatTile
              label="Bottles sold"
              value={formatQty(report.sales.total.bottles)}
              hint={returnedHint(report)}
            />
            <StatTile
              label="Oil used"
              value={formatVolume(report.oilUsedMl)}
              hint={formatKgBottles(report.oilUsedMl)}
              href="/stock/oil"
            />
            <StatTile
              label="Still to collect"
              value={formatInr(report.unpaid.amountCents)}
              hint={`${formatQty(report.unpaid.count)} unpaid ${report.unpaid.count === 1 ? "invoice" : "invoices"} today`}
              href="/invoices/ar"
            />
          </StatGrid>
          <SalesByChannelCard sales={report.sales} />
          <Grid columns={{ minWidth: 440, max: 2 }} gap={6} align="start">
            <TopPerfumes rows={report.topPerfumes} />
            <CustomerPayments report={report} />
          </Grid>
          <OilRunningOut rows={report.oilRunningOut} />
        </>
      )}
    </VStack>
  );
}

function returnedHint({ returned }: OperationsReport): string {
  const parts = [
    returned.byCustomers.bottles > 0
      ? `${formatQty(returned.byCustomers.bottles)} returned by customers`
      : null,
    returned.cancelled.bottles > 0
      ? `${formatQty(returned.cancelled.bottles)} cancelled before sending`
      : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : "None came back";
}

function TopPerfumes({ rows }: { rows: OperationsReport["topPerfumes"] }) {
  return (
    <SectionCard title="Top 10 perfumes by bottles sold">
      {rows.length === 0 ? (
        <Empty
          title="No bottles sold in this period"
          description="Pick a longer period, or record a sale."
          action={<Button label="New sale" href="/sales/new" variant="secondary" />}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Perfume</TableHeaderCell>
                  <TableHeaderCell className={NUMBER}>Shop</TableHeaderCell>
                  <TableHeaderCell className={NUMBER}>Website</TableHeaderCell>
                  <TableHeaderCell className={NUMBER}>Total</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.variantId}>
                    <TableCell>
                      <Link href={`/products/${row.productId}`} className={LINK}>
                        {row.productName}
                      </Link>{" "}
                      <Text color="secondary">{row.sizeMl} ml</Text>
                    </TableCell>
                    <TableCell className={NUMBER}>
                      {formatQty(row.quantity - row.websiteQuantity)}
                    </TableCell>
                    <TableCell className={NUMBER}>{formatQty(row.websiteQuantity)}</TableCell>
                    <TableCell className={NUMBER}>
                      <Text weight="semibold" hasTabularNumbers>{formatQty(row.quantity)}</Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {rows.map((row) => (
                <ListItem
                  key={row.variantId}
                  href={`/products/${row.productId}`}
                  label={`${row.productName}, ${row.sizeMl} ml`}
                  description={`Shop ${formatQty(row.quantity - row.websiteQuantity)}, website ${formatQty(row.websiteQuantity)}`}
                  endContent={
                    <Text weight="semibold" hasTabularNumbers>{formatQty(row.quantity)}</Text>
                  }
                />
              ))}
            </List>
          </div>
        </>
      )}
    </SectionCard>
  );
}

/** Money that came in. A website order is paid online before it counts as a sale. */
function CustomerPayments({ report }: { report: OperationsReport }) {
  const { website } = report.sales;
  const rows = [
    ...report.shopPayments.map((row) => ({
      name: PAYMENT_METHOD_WORDS[row.method],
      count: row.count,
      amountCents: row.amountCents,
    })),
    {
      name: "Website online payment",
      count: website.orders,
      amountCents: website.salesCents + website.deliveryCents,
    },
  ].filter((row) => row.count > 0);
  return (
    <SectionCard title="How customers paid">
      {rows.length === 0 ? (
        <Empty
          title="No payments in this period"
          description="Pick a longer period, or see who still has to pay."
          action={<Button label="Unpaid invoices" href="/invoices/ar" variant="secondary" />}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell>Paid by</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Payments</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Received</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.name}>
                <TableCell>{row.name}</TableCell>
                <TableCell className={NUMBER}>{formatQty(row.count)}</TableCell>
                <TableCell className={NUMBER}>
                  <Text weight="semibold" hasTabularNumbers>{formatInr(row.amountCents)}</Text>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </SectionCard>
  );
}

function lastsAbout({ freeMl, daysLeft }: OperationsReport["oilRunningOut"][number]): string {
  if (freeMl <= 0) return "None left";
  if (!daysLeft) return "Under a day";
  return `${formatQty(daysLeft)} ${daysLeft === 1 ? "day" : "days"}`;
}

function OilRunningOut({ rows }: { rows: OperationsReport["oilRunningOut"] }) {
  return (
    <SectionCard
      title="Oil that runs out first"
      description="At the speed it was used in this period."
      actions={<Button label="See all oil" href="/stock/oil" variant="secondary" />}
    >
      {rows.length === 0 ? (
        <Empty
          title="No oil used in this period"
          description="Pick a longer period to see how long the oil lasts."
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Perfume</TableHeaderCell>
                  <TableHeaderCell className={NUMBER}>Free</TableHeaderCell>
                  <TableHeaderCell className={NUMBER}>Used</TableHeaderCell>
                  <TableHeaderCell className={NUMBER}>Lasts about</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.productId}>
                    <TableCell>
                      <Link href={`/products/${row.productId}`} className={LINK}>
                        {row.productName}
                      </Link>
                    </TableCell>
                    <TableCell className={NUMBER}>{formatVolume(row.freeMl)}</TableCell>
                    <TableCell className={NUMBER}>{formatVolume(row.usedMl)}</TableCell>
                    <TableCell className={NUMBER}>
                      <Text weight="semibold" hasTabularNumbers>
                        {lastsAbout(row)}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {rows.map((row) => (
                <ListItem
                  key={row.productId}
                  href={`/products/${row.productId}`}
                  label={row.productName}
                  description={`${formatVolume(row.freeMl)} free, ${formatVolume(row.usedMl)} used`}
                  endContent={
                    <Text weight="semibold" hasTabularNumbers>{lastsAbout(row)}</Text>
                  }
                />
              ))}
            </List>
          </div>
        </>
      )}
    </SectionCard>
  );
}

function Empty({
  title,
  description,
  action,
}: Readonly<{ title: string; description: string; action?: ReactNode }>) {
  return (
    <div className="p-6">
      <EmptyState headingLevel={3} title={title} description={description} actions={action} />
    </div>
  );
}
