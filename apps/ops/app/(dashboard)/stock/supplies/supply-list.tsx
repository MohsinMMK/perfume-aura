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
import { StatusText } from "@/components/astryx/status-text";
import { formatSupply, supplyKindLabel } from "@/components/supplies/supply-options";
import { SupplyRowActions } from "@/components/supplies/supply-row-actions";
import type { SupplyRow } from "@/lib/production";
import type { StatusWord } from "@/lib/status-words";

type RowAccess = { canAdd: boolean; canCorrect: boolean; canViewCost: boolean };

type Props = {
  supplies: SupplyRow[];
  usage: Record<string, number>;
  access: RowAccess;
};

function supplyStatus(row: SupplyRow): StatusWord {
  if (row.status === "archived") return { label: "Archived", tone: "neutral" };
  if (row.quantityOnHand - row.reservedQuantity <= 0) return { label: "None left", tone: "error" };
  return row.isLow ? { label: "Low", tone: "warning" } : { label: "Enough", tone: "success" };
}

export function SupplyList({ supplies, usage, access }: Props) {
  // Held and free only say something while a website checkout holds an item.
  const hasHeld = supplies.some((row) => row.reservedQuantity > 0);
  const hasActions = access.canAdd || access.canCorrect;
  if (supplies.length === 0) {
    return (
      <SectionCard title="Packaging and base">
        <EmptyState
          headingLevel={3}
          title="No packaging yet"
          description="Press New item for each bottle, each box and the base you use."
        />
      </SectionCard>
    );
  }
  return (
    <SectionCard title="Packaging and base">
      <div className="hidden md:block">
        <Table hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell className="min-w-40">Name</TableHeaderCell>
              <TableHeaderCell className="w-32">Type</TableHeaderCell>
              <TableHeaderCell className="w-20 text-right">Size</TableHeaderCell>
              <TableHeaderCell className="w-24 text-right">On hand</TableHeaderCell>
              {hasHeld ? (
                <>
                  <TableHeaderCell className="w-20 text-right">Held</TableHeaderCell>
                  <TableHeaderCell className="w-24 text-right">Free</TableHeaderCell>
                </>
              ) : null}
              <TableHeaderCell className="w-32 text-right">Used in 30 days</TableHeaderCell>
              <TableHeaderCell className="w-28 text-right">Reorder at</TableHeaderCell>
              <TableHeaderCell className="w-28">Status</TableHeaderCell>
              {hasActions ? (
                <TableHeaderCell className="w-52 text-right">
                  <span className="sr-only">Actions</span>
                </TableHeaderCell>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {supplies.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <Text weight="medium">{row.name}</Text>
                </TableCell>
                <TableCell>{supplyKindLabel[row.kind]}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.sizeMl ? `${row.sizeMl}\u00a0ml` : "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSupply(row.kind, row.quantityOnHand)}
                </TableCell>
                {hasHeld ? (
                  <>
                    <TableCell className="text-right tabular-nums">
                      {formatSupply(row.kind, row.reservedQuantity)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatSupply(row.kind, row.quantityOnHand - row.reservedQuantity)}
                    </TableCell>
                  </>
                ) : null}
                <TableCell className="text-right tabular-nums">
                  {formatSupply(row.kind, usage[row.id] ?? 0)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSupply(row.kind, row.reorderLevel)}
                </TableCell>
                <TableCell>
                  <StatusText status={supplyStatus(row)} />
                </TableCell>
                {hasActions ? (
                  <TableCell className="text-right">
                    <SupplyRowActions supply={row} {...access} />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="md:hidden">
        <List hasDividers>
          {supplies.map((row) => {
            const facts = [
              `${formatSupply(row.kind, row.quantityOnHand)} on hand`,
              row.reservedQuantity > 0
                ? `${formatSupply(row.kind, row.reservedQuantity)} held, ${formatSupply(row.kind, row.quantityOnHand - row.reservedQuantity)} free`
                : null,
              `${formatSupply(row.kind, usage[row.id] ?? 0)} used in 30 days`,
              `reorder at ${formatSupply(row.kind, row.reorderLevel)}`,
            ].filter(Boolean);
            return (
              <ListItem
                key={row.id}
                align="start"
                label={<Text weight="medium">{row.name}</Text>}
                endContent={<StatusText status={supplyStatus(row)} />}
                description={
                  <VStack gap={2}>
                    <Text as="p" size="sm" color="secondary">
                      {supplyKindLabel[row.kind]}
                      {row.sizeMl ? `, ${row.sizeMl} ml` : ""}
                    </Text>
                    <Text as="p" size="sm" color="secondary">
                      {facts.join(" · ")}
                    </Text>
                    <SupplyRowActions supply={row} {...access} />
                  </VStack>
                }
              />
            );
          })}
        </List>
      </div>
    </SectionCard>
  );
}
