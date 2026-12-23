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
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import type { FinanceSummary } from "@/lib/finance";
import { formatInr, formatQty } from "@/lib/money";

type Line = { label: string; hint?: string; cents: number };

/** Sales down to profit; every line adds to the total, so minus lines show a minus. */
export function ProfitStatement({ summary }: { summary: FinanceSummary }) {
  const { sales, returned } = summary;
  const lines: Line[] = [
    { label: "Shop sales", cents: sales.shop.salesCents },
    { label: "Website sales", cents: sales.website.salesCents },
    { label: "Delivery charged to website customers", cents: sales.website.deliveryCents },
    { label: "Refunds sent", cents: -sales.total.refundedCents },
    {
      label: "Cost of bottles sold",
      hint:
        summary.cogsLegacyCurrentCents > 0
          ? `${formatInr(summary.cogsLegacyCurrentCents)} of this is an estimate: the cost was not saved when those bottles were sold`
          : `${formatQty(sales.total.bottles)} ${sales.total.bottles === 1 ? "bottle" : "bottles"}`,
      cents: -summary.cogsTotalCents,
    },
    ...backInStock("Returned by customers", returned.byCustomers),
    ...backInStock("Cancelled before sending", returned.cancelled),
  ];

  return (
    <SectionCard
      title="Profit"
      description="Does not include Cashfree or courier charges, or money given back for shop returns."
    >
      <Table>
        <TableHeader>
          <TableRow isHeaderRow>
            <TableHeaderCell>What</TableHeaderCell>
            <TableHeaderCell className="text-right">Amount</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.label}>
              <TableCell>
                <VStack>
                  <Text>{line.label}</Text>
                  {line.hint ? (
                    <Text size="sm" color="secondary">{line.hint}</Text>
                  ) : null}
                </VStack>
              </TableCell>
              <TableCell className="text-right">
                <Text hasTabularNumbers>{formatInr(line.cents || 0)}</Text>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>
              <Text weight="semibold">Profit before other costs</Text>
            </TableCell>
            <TableCell className="text-right">
              <Text size="lg" weight="semibold" hasTabularNumbers>
                {formatInr(summary.profitCents)}
              </Text>
            </TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </SectionCard>
  );
}

function backInStock(reason: string, back: { bottles: number; costCents: number }): Line[] {
  if (back.bottles === 0) return [];
  return [{
    label: `Cost back: ${reason.toLowerCase()}`,
    hint: `${formatQty(back.bottles)} ${back.bottles === 1 ? "bottle" : "bottles"} back in stock`,
    cents: back.costCents,
  }];
}
