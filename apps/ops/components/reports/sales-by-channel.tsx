import { List, ListItem } from "@astryxdesign/core/List";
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
import { SectionCard } from "@/components/astryx/section-card";
import { formatInr, formatQty } from "@/lib/money";
import type { ChannelSales, SalesByChannel } from "@perfume-aura/db";

const NUMBER = "text-right tabular-nums";

/** Shop, website and both together, from the one sales read. */
export function SalesByChannelCard({ sales }: { sales: SalesByChannel }) {
  return (
    <SectionCard title="Sales by channel">
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell>Where</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Orders</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Bottles</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Sales</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Delivery charged</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Refunded</TableHeaderCell>
              <TableHeaderCell className={NUMBER}>Net</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            <ChannelRow name="Shop" row={sales.shop} />
            <ChannelRow name="Website" row={sales.website} />
          </TableBody>
          <TableFooter>
            <ChannelRow name="Total" row={sales.total} isTotal />
          </TableFooter>
        </Table>
      </div>
      <div className="md:hidden">
        <List hasDividers>
          <ChannelItem name="Shop" row={sales.shop} />
          <ChannelItem name="Website" row={sales.website} />
          <ChannelItem name="Total" row={sales.total} />
        </List>
      </div>
    </SectionCard>
  );
}

function ChannelRow({
  name,
  row,
  isTotal = false,
}: Readonly<{ name: string; row: ChannelSales; isTotal?: boolean }>) {
  const weight = isTotal ? "semibold" : "normal";
  const cells = [
    formatQty(row.orders),
    formatQty(row.bottles),
    formatInr(row.salesCents),
    formatInr(row.deliveryCents),
    formatInr(row.refundedCents),
  ];
  return (
    <TableRow>
      <TableCell>
        <Text weight={isTotal ? "semibold" : "medium"}>{name}</Text>
      </TableCell>
      {cells.map((value, index) => (
        <TableCell key={index} className={NUMBER}>
          <Text weight={weight} hasTabularNumbers>{value}</Text>
        </TableCell>
      ))}
      <TableCell className={NUMBER}>
        <Text weight="semibold" hasTabularNumbers>{formatInr(row.netCents)}</Text>
      </TableCell>
    </TableRow>
  );
}

function ChannelItem({ name, row }: Readonly<{ name: string; row: ChannelSales }>) {
  const details = [
    `${formatQty(row.orders)} ${row.orders === 1 ? "order" : "orders"}, ${formatQty(row.bottles)} ${row.bottles === 1 ? "bottle" : "bottles"}`,
    `Sales ${formatInr(row.salesCents)}`,
    row.deliveryCents > 0 ? `Delivery charged ${formatInr(row.deliveryCents)}` : null,
    row.refundedCents > 0 ? `Refunded ${formatInr(row.refundedCents)}` : null,
  ].filter((detail) => detail !== null);
  return (
    <ListItem
      align="start"
      label={name}
      description={
        <>
          {details.map((detail) => (
            <Text key={detail} size="sm" color="secondary" className="block">{detail}</Text>
          ))}
        </>
      }
      endContent={
        <Text weight="semibold" hasTabularNumbers>{formatInr(row.netCents)}</Text>
      }
    />
  );
}
