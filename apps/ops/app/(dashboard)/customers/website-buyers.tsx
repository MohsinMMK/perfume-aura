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
import { SortHeader, type SortLinks } from "@/components/navigation/sort-header";
import { formatBusinessDate } from "@/lib/business-date";
import { formatQty } from "@/lib/money";
import type { WebsiteBuyerRow } from "@/lib/website-buyers";

const NO_NAME = "No name given";

function orderHref(orderNumber: string) {
  return `/commerce/orders/${encodeURIComponent(orderNumber)}`;
}

function ordersText(count: number) {
  return `${formatQty(count)} ${count === 1 ? "order" : "orders"}`;
}

/** People who bought on the website. They have no page here, so a row opens their newest order. */
export function WebsiteBuyers({
  buyers,
  links,
}: {
  buyers: readonly WebsiteBuyerRow[];
  links: SortLinks;
}) {
  return (
    <>
      <div className="hidden md:block">
        <Table hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <SortHeader links={links} sortKey="name">
                Name
              </SortHeader>
              <TableHeaderCell>Phone</TableHeaderCell>
              <TableHeaderCell>City</TableHeaderCell>
              <SortHeader links={links} sortKey="last" first="descending">
                Last ordered
              </SortHeader>
              <TableHeaderCell>Newest order</TableHeaderCell>
              <SortHeader links={links} sortKey="orders" first="descending" className="text-right">
                Orders
              </SortHeader>
            </TableRow>
          </TableHeader>
          <TableBody>
            {buyers.map((buyer) => (
              <TableRow key={buyer.orderNumber}>
                <TableCell>{buyer.name ?? NO_NAME}</TableCell>
                <TableCell>{buyer.phone ?? "—"}</TableCell>
                <TableCell>{buyer.city ?? "—"}</TableCell>
                <TableCell>
                  <Text color="secondary">{formatBusinessDate(buyer.lastOrderedAt)}</Text>
                </TableCell>
                <TableCell>
                  <Link
                    href={orderHref(buyer.orderNumber)}
                    className="font-medium text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                  >
                    {buyer.orderNumber}
                  </Link>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(buyer.orderCount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <List hasDividers className="md:hidden">
        {buyers.map((buyer) => (
          <ListItem
            key={buyer.orderNumber}
            href={orderHref(buyer.orderNumber)}
            label={buyer.name ?? NO_NAME}
            description={
              <Text size="sm" color="secondary">
                {[buyer.phone, buyer.city].filter(Boolean).join(" · ") || buyer.orderNumber}
              </Text>
            }
            endContent={
              <Text size="sm" color="secondary">
                {ordersText(buyer.orderCount)} · {formatBusinessDate(buyer.lastOrderedAt)}
              </Text>
            }
          />
        ))}
      </List>
    </>
  );
}
