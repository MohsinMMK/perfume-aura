import type { ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { StatusText } from "@/components/astryx/status-text";
import { formatBusinessDate } from "@/lib/business-date";
import { formatQty } from "@/lib/money";
import type { PerfumeActivity, PerfumeOrder } from "@/lib/perfume-summary";
import { statusWord } from "@/lib/status-words";
import { formatKgBottles, formatVolume } from "@/lib/volume";

export function OilSection({
  oil,
  productName,
}: {
  oil: PerfumeActivity["oil"];
  productName: string;
}) {
  return (
    <SectionCard
      title="Oil"
      padded
      actions={
        <Button
          label="Open in Oil"
          href={`/stock/oil?${new URLSearchParams({ filter: "all", q: productName })}`}
          variant="secondary"
        />
      }
    >
      <VStack gap={4}>
        <MetadataList>
          <MetadataListItem label="Left">
            {formatVolume(oil.leftMl)}
            {oil.leftMl > 0 ? ` (${formatKgBottles(oil.leftMl)})` : ""}
          </MetadataListItem>
          {oil.heldMl > 0 ? (
            <MetadataListItem label="Held for website checkouts">
              {formatVolume(oil.heldMl)}
            </MetadataListItem>
          ) : null}
          <MetadataListItem label="Used in 30 days">{formatVolume(oil.usedMl)}</MetadataListItem>
        </MetadataList>
        {oil.purchases.length === 0 ? (
          <Text as="p" color="secondary">
            No oil bought yet.
          </Text>
        ) : (
          <VStack gap={2}>
            <Heading level={3}>Last purchases</Heading>
            <List hasDividers>
              {oil.purchases.map((purchase) => (
                <ListItem
                  key={purchase.id}
                  label={formatBusinessDate(purchase.boughtOn)}
                  description={purchase.supplierName ?? undefined}
                  endContent={
                    <Text hasTabularNumbers>{formatVolume(purchase.receivedQuantityMl)}</Text>
                  }
                />
              ))}
            </List>
          </VStack>
        )}
      </VStack>
    </SectionCard>
  );
}

export function SoldSection({
  activity: { soldInPeriod, soldEver },
}: {
  activity: Pick<PerfumeActivity, "soldInPeriod" | "soldEver">;
}) {
  const row = (label: string, last30: number, ever: number): ReactNode => (
    <MetadataListItem label={label}>
      {formatQty(last30)} in 30 days, {formatQty(ever)} in total
    </MetadataListItem>
  );
  return (
    <SectionCard title="Bottles sold" padded>
      <MetadataList>
        {row("Shop", soldInPeriod.shop, soldEver.shop)}
        {row("Website", soldInPeriod.website, soldEver.website)}
      </MetadataList>
    </SectionCard>
  );
}

export function OrdersSection({ orders }: { orders: PerfumeOrder[] }) {
  return (
    <SectionCard title="Latest online orders" padded={orders.length === 0}>
      {orders.length === 0 ? (
        <Text as="p" color="secondary">
          Nobody has ordered this perfume online yet.
        </Text>
      ) : (
        <List hasDividers>
          {orders.map((order) => (
            <ListItem
              key={order.orderNumber}
              label={
                <Link
                  href={`/commerce/orders/${encodeURIComponent(order.orderNumber)}`}
                  className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                >
                  {order.orderNumber}
                </Link>
              }
              description={
                <Text size="sm" color="secondary">
                  {formatBusinessDate(order.placedAt)} · {formatQty(order.quantity)}{" "}
                  {order.quantity === 1 ? "bottle" : "bottles"}
                </Text>
              }
              endContent={
                <HStack>
                  <StatusText status={deliveryStatus(order)} />
                </HStack>
              }
            />
          ))}
        </List>
      )}
    </SectionCard>
  );
}

/** A cancelled or returned order says so; otherwise, where the parcel is. */
function deliveryStatus({ status, shipmentStatus }: PerfumeOrder) {
  if (status === "cancelled" || status === "returned" || shipmentStatus === null) {
    return statusWord("order", status);
  }
  return statusWord("shipment", shipmentStatus);
}
