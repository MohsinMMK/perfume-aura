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
import { FormDialog } from "@/components/astryx/form-dialog";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { SizeActions } from "@/components/products/size-actions";
import { AddSizeForm } from "@/components/products/size-forms";
import { CanMake } from "@/components/stock/can-make";
import { bottleStatus } from "@/lib/bottle-status";
import { formatInr, formatQty } from "@/lib/money";
import type { VariantCapacityRow } from "@/lib/production";
import type { BottleMaterialCost } from "@perfume-aura/db";
import type { ProductDetail, VariantRow } from "@/lib/products";

export type SizeAccess = { canAdd: boolean; canCorrect: boolean; canManage: boolean };

type Props = {
  product: ProductDetail;
  capacity: Record<string, VariantCapacityRow>;
  /** Empty for people who may not see cost. */
  materialCosts: Record<string, BottleMaterialCost>;
  access: SizeAccess;
};

export function SizeTable({ product, capacity, materialCosts, access }: Props) {
  const isActive = product.status === "active";
  // Held and free only say something while a website checkout holds a bottle.
  const hasHeld = product.variants.some((size) => size.qtyReserved > 0);
  const hasMore = Object.values(access).some(Boolean);
  const recipe = Object.values(capacity).find((row) => row.concentrationPercent !== null);
  const percent = recipe?.concentrationPercent ?? null;
  const statusOf = (size: VariantRow) =>
    bottleStatus({
      ...size,
      isActive: isActive && size.status === "active",
      canMake: capacity[size.id]?.canMake ?? null,
    });
  const actionsFor = (size: VariantRow) => (
    <SizeActions
      productName={product.name}
      isPerfumeActive={isActive}
      size={size}
      {...access}
    />
  );

  return (
    <SectionCard
      title="Sizes"
      description={
        product.seriesId === null
          ? "Not in a series, so only bottles on the shelf can be sold."
          : percent === null
            ? undefined
            : `Each bottle is ${percent}% oil and ${100 - percent}% base. Sizes share the same oil, so do not add up what they can make.`
      }
      actions={
        access.canManage && isActive ? (
          <FormDialog label="Add size" title="Add a size" subtitle={product.name} width={480}>
            <AddSizeForm
              productId={product.id}
              productName={product.name}
              isMadeWhenSold={product.seriesId !== null}
            />
          </FormDialog>
        ) : undefined
      }
    >
      {product.variants.length === 0 ? (
        <EmptyState
          headingLevel={3}
          title="No sizes yet"
          description={
            access.canManage
              ? "Press Add size to set a price and start selling it."
              : "The owner adds sizes and prices."
          }
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="min-w-32">Size</TableHeaderCell>
                  {access.canManage ? (
                    <TableHeaderCell className="w-44 text-right">Price</TableHeaderCell>
                  ) : null}
                  <TableHeaderCell className="w-24 text-right">On hand</TableHeaderCell>
                  {hasHeld ? (
                    <>
                      <TableHeaderCell className="w-20 text-right">Held</TableHeaderCell>
                      <TableHeaderCell className="w-20 text-right">Free</TableHeaderCell>
                    </>
                  ) : null}
                  <TableHeaderCell className="w-44 text-right">Can make</TableHeaderCell>
                  <TableHeaderCell className="w-28 text-right">Reorder at</TableHeaderCell>
                  <TableHeaderCell className="w-40">Status</TableHeaderCell>
                  {hasMore ? (
                    <TableHeaderCell className="w-16 text-right">
                      <span className="sr-only">Actions</span>
                    </TableHeaderCell>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {product.variants.map((size) => (
                  <TableRow key={size.id}>
                    <TableCell>
                      <VStack gap={0.5}>
                        <Text weight="medium">{size.sizeMl} ml</Text>
                        <Text size="sm" color="secondary">
                          {size.sku}
                        </Text>
                      </VStack>
                    </TableCell>
                    {access.canManage ? (
                      <TableCell className="text-right tabular-nums">
                        <VStack gap={0.5} align="end">
                          {size.retailCents === null ? "—" : formatInr(size.retailCents)}
                          {size.costCents ? (
                            <Text size="sm" color="secondary">
                              Costs {formatInr(size.costCents)}
                            </Text>
                          ) : null}
                          <MaterialCost cost={materialCosts[size.id]} />
                        </VStack>
                      </TableCell>
                    ) : null}
                    <TableCell className="text-right tabular-nums">
                      {formatQty(size.quantityOnHand)}
                    </TableCell>
                    {hasHeld ? (
                      <>
                        <TableCell className="text-right tabular-nums">
                          {formatQty(size.qtyReserved)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatQty(size.quantityOnHand - size.qtyReserved)}
                        </TableCell>
                      </>
                    ) : null}
                    <TableCell className="text-right">
                      <CanMake capacity={capacity[size.id]} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQty(size.reorderLevel)}
                    </TableCell>
                    <TableCell>
                      <StatusText status={statusOf(size)} />
                    </TableCell>
                    {hasMore ? (
                      <TableCell className="text-right">{actionsFor(size)}</TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden">
            <List hasDividers>
              {product.variants.map((size) => (
                <ListItem
                  key={size.id}
                  align="start"
                  label={
                    <Text weight="medium">
                      {size.sizeMl} ml
                      {size.retailCents === null ? "" : ` · ${formatInr(size.retailCents)}`}
                    </Text>
                  }
                  endContent={actionsFor(size)}
                  description={
                    <VStack gap={1}>
                      <Text size="sm" color="secondary" hasTabularNumbers>
                        {sizeFacts(size, capacity[size.id])}
                      </Text>
                      <MaterialCost cost={materialCosts[size.id]} />
                      <StatusText status={statusOf(size)} />
                      <Text size="sm" color="secondary">
                        {size.sku}
                      </Text>
                    </VStack>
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

/** What the purchases say one bottle costs, next to the cost typed for it. */
function MaterialCost({ cost }: { cost: BottleMaterialCost | undefined }) {
  if (!cost) return null;
  return (
    <Text size="sm" color="secondary" hasTabularNumbers>
      {cost.costCents === null
        ? `Materials: no price for ${cost.unpriced.join(", ")}`
        : `Materials ${formatInr(cost.costCents)}`}
    </Text>
  );
}

function sizeFacts(size: VariantRow, capacity: VariantCapacityRow | undefined): string {
  return [
    `${formatQty(size.quantityOnHand)} on hand`,
    size.qtyReserved > 0
      ? `${formatQty(size.qtyReserved)} held, ${formatQty(size.quantityOnHand - size.qtyReserved)} free`
      : null,
    capacity ? (capacity.blocker ?? `can make ${formatQty(capacity.canMake)}`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
