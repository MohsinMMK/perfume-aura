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
import { SectionCard } from "@/components/astryx/section-card";
import { PaginationNav } from "@/components/pagination-nav";
import { formatBusinessDate } from "@/lib/business-date";
import { formatInr } from "@/lib/money";
import type { OilPurchaseRow } from "@/lib/oil-reads";
import type { PaginatedResult } from "@/lib/pagination";
import { formatVolume } from "@/lib/volume";

type Props = { result: PaginatedResult<OilPurchaseRow>; canViewCost: boolean };

const boughtOn = (row: OilPurchaseRow) =>
  formatBusinessDate(row.receivedDate ?? row.createdAt);

export function OilPurchases({ result, canViewCost }: Props) {
  return (
    <SectionCard title="Purchases" description="The oldest oil is used first.">
      {result.items.length === 0 ? (
        <EmptyState
          headingLevel={3}
          title="No oil bought yet"
          description="Press Add oil when you buy some."
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="w-32">Bought on</TableHeaderCell>
                  <TableHeaderCell className="min-w-40">Perfume</TableHeaderCell>
                  <TableHeaderCell className="w-28 text-right">Amount</TableHeaderCell>
                  <TableHeaderCell className="w-28 text-right">Left</TableHeaderCell>
                  <TableHeaderCell className="w-44">Supplier</TableHeaderCell>
                  <TableHeaderCell className="w-36">Bill number</TableHeaderCell>
                  {canViewCost ? (
                    <TableHeaderCell className="w-32 text-right">Cost</TableHeaderCell>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{boughtOn(row)}</TableCell>
                    <TableCell>
                      <VStack gap={0.5}>
                        <Text weight="medium">{row.productName}</Text>
                        {row.note ? (
                          <Text size="sm" color="secondary" maxLines={2}>
                            {row.note}
                          </Text>
                        ) : null}
                      </VStack>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatVolume(row.receivedMl)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatVolume(row.leftMl)}
                    </TableCell>
                    <TableCell>{row.supplierName ?? ""}</TableCell>
                    <TableCell>{row.supplierReference ?? ""}</TableCell>
                    {canViewCost ? (
                      <TableCell className="text-right tabular-nums">
                        {row.totalCostCents === null ? "Not entered" : formatInr(row.totalCostCents)}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {result.items.map((row) => (
                <ListItem
                  key={row.id}
                  align="start"
                  label={row.productName}
                  endContent={
                    <Text hasTabularNumbers>
                      {formatVolume(row.leftMl)} of {formatVolume(row.receivedMl)} left
                    </Text>
                  }
                  description={
                    <Text as="p" size="sm" color="secondary">
                      {[
                        boughtOn(row),
                        row.supplierName,
                        row.supplierReference ? `Bill ${row.supplierReference}` : null,
                        canViewCost && row.totalCostCents !== null
                          ? formatInr(row.totalCostCents)
                          : null,
                        row.note,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  }
                />
              ))}
            </List>
          </div>
        </>
      )}
      <PaginationNav
        pathname="/stock/oil"
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        search={{ view: "purchases" }}
      />
    </SectionCard>
  );
}
