import { notFound } from "next/navigation";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import { RefundRequestForm } from "@/components/commerce/refund-request-form";
import { ShipmentUpdateForm } from "@/components/commerce/shipment-update-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { formatBusinessDateTime } from "@/lib/business-date";
import { getCommerceOrderDetail, type CommerceOrderDetail } from "@/lib/commerce";
import { humanizeCode, type ShippingAddressView } from "@/lib/commerce-fulfilment";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

function addressLines(address: ShippingAddressView): string[] {
  const cityLine = [address.city, address.state].filter(Boolean).join(", ");
  return [
    address.addressLine1,
    address.addressLine2,
    address.landmark ? `Landmark: ${address.landmark}` : null,
    [cityLine, address.postalCode].filter(Boolean).join(" ") || null,
    address.country,
  ].filter((line): line is string => Boolean(line));
}

function DetailRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <HStack justify="between" gap={4} wrap="wrap">
      <Text type="supporting">{label}</Text>
      <Text hasTabularNumbers>{value}</Text>
    </HStack>
  );
}

function ShipmentCard({ detail }: Readonly<{ detail: CommerceOrderDetail }>) {
  const { order, shipment } = detail;
  const milestones = shipment
    ? [
      { label: "Created", at: shipment.createdAt },
      { label: "Shipped", at: shipment.shippedAt },
      { label: "Delivered", at: shipment.deliveredAt },
      { label: "Returned to origin", at: shipment.rtoAt },
      { label: "Last updated", at: shipment.updatedAt },
    ].filter((milestone): milestone is { label: string; at: Date } => milestone.at !== null)
    : [];
  return (
    <Card>
      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2} wrap="wrap">
          <Heading level={2}>Shipment</Heading>
          <Token size="sm" label={shipment ? humanizeCode(shipment.status) : "Not created"} color="gray" />
        </HStack>
        {shipment ? (
          <VStack gap={1}>
            <DetailRow label="Courier" value={shipment.courier ?? "Not entered"} />
            <DetailRow label="Tracking number (AWB)" value={shipment.trackingNumber ?? "Not entered"} />
            {milestones.map((milestone) => (
              <DetailRow key={milestone.label} label={milestone.label} value={formatBusinessDateTime(milestone.at)} />
            ))}
          </VStack>
        ) : (
          <Text as="p" color="secondary">No shipment has been recorded for this order yet.</Text>
        )}
        <ShipmentUpdateForm
          isCollapsible={false}
          shipment={{
            orderId: order.id,
            orderNumber: order.orderNumber,
            shipmentStatus: shipment?.status ?? null,
            courier: shipment?.courier ?? null,
            trackingNumber: shipment?.trackingNumber ?? null,
            updatedAt: shipment?.updatedAt.toISOString() ?? null,
          }}
        />
      </VStack>
    </Card>
  );
}

export default async function CommerceOrderDetailPage({
  params,
}: Readonly<{ params: Promise<{ orderNumber: string }> }>) {
  await requireCapability("commerce.view", { redirectToLogin: true });
  const { orderNumber } = await params;
  const result = await safeDbQuery(() => getCommerceOrderDetail(orderNumber));
  if (result.error) return <DbUnavailableState message={result.error} />;
  if (!result.data) notFound();
  const detail = result.data;
  const { order, payment, items, events } = detail;
  const address = order.shippingAddress;

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <VStack gap={2}>
        <PageBreadcrumbs
          items={[
            { label: "Orders & delivery", href: "/commerce/orders" },
            { label: order.orderNumber },
          ]}
        />
        <HStack justify="between" align="start" gap={4} wrap="wrap">
          <VStack gap={1}>
            <Heading level={1}>{order.orderNumber}</Heading>
            <Text as="p" color="secondary">
              Placed {formatBusinessDateTime(order.placedAt)}
              {order.cancelledAt ? ` · Cancelled ${formatBusinessDateTime(order.cancelledAt)}` : ""}
            </Text>
          </VStack>
          <Token size="sm" label={humanizeCode(order.status)} color="gray" />
        </HStack>
      </VStack>

      <div className="grid gap-6 lg:grid-cols-2">
        <ShipmentCard detail={detail} />
        <Card>
          <VStack gap={3}>
            <Heading level={2}>Deliver to</Heading>
            <VStack gap={1}>
              <Text weight="medium">{address.recipientName ?? "Recipient not recorded"}</Text>
              {addressLines(address).map((line) => (
                <Text key={line} as="p">{line}</Text>
              ))}
              {address.phone ? <Text as="p">Phone {address.phone}</Text> : null}
              {address.alternatePhone ? <Text as="p">Alternate phone {address.alternatePhone}</Text> : null}
              <Text as="p" type="supporting">
                {order.guestEmail ?? "Account customer"}
                {order.isAccountOrder ? " · signed-in account" : " · guest checkout"}
              </Text>
            </VStack>
            <Text as="p" type="supporting">
              This is the address saved with the order; later changes to the customer&apos;s address book do not alter it.
            </Text>
          </VStack>
        </Card>
      </div>

      <Card padding={0} className="overflow-hidden">
        <VStack gap={0}>
          <Heading level={2} className="p-4">Items</Heading>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Product</TableHeaderCell>
                <TableHeaderCell>SKU</TableHeaderCell>
                <TableHeaderCell className="text-right">Quantity</TableHeaderCell>
                <TableHeaderCell className="text-right">Fulfilled</TableHeaderCell>
                {payment ? <TableHeaderCell className="text-right">Unit price</TableHeaderCell> : null}
                {payment ? <TableHeaderCell className="text-right">Line total</TableHeaderCell> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <VStack gap={0.5}>
                      <Text weight="medium">{item.productName}</Text>
                      <Text type="supporting">{item.sizeMl} ml</Text>
                    </VStack>
                  </TableCell>
                  <TableCell>{item.sku}</TableCell>
                  <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                  <TableCell className="text-right tabular-nums">{item.fulfilledQuantity}</TableCell>
                  {payment ? <TableCell className="text-right tabular-nums">{item.unitPriceAmountMinor === null ? "—" : formatInr(item.unitPriceAmountMinor)}</TableCell> : null}
                  {payment ? <TableCell className="text-right tabular-nums">{item.lineTotalAmountMinor === null ? "—" : formatInr(item.lineTotalAmountMinor)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </VStack>
      </Card>

      {payment ? (
        <Card>
          <VStack gap={3}>
            <HStack justify="between" align="center" gap={2} wrap="wrap">
              <Heading level={2}>Payment</Heading>
              <Token size="sm" label={humanizeCode(payment.paymentState)} color="gray" />
            </HStack>
            <VStack gap={1}>
              <DetailRow label="Subtotal" value={formatInr(payment.subtotalAmountMinor)} />
              <DetailRow label="Shipping" value={formatInr(payment.shippingAmountMinor)} />
              <DetailRow label="Tax" value={formatInr(payment.taxAmountMinor)} />
              <DetailRow label="Discount" value={formatInr(payment.discountAmountMinor)} />
              <DetailRow label="Total" value={formatInr(payment.totalAmountMinor)} />
            </VStack>
            {payment.paymentState === "paid" || payment.paymentState === "partially_refunded"
              ? <RefundRequestForm orderId={order.id} />
              : null}
          </VStack>
        </Card>
      ) : null}

      <Card padding={0} className="overflow-hidden">
        <VStack gap={0}>
          <Heading level={2} className="p-4">Order history</Heading>
          {events.length === 0 ? (
            <Text as="p" color="secondary" className="px-4 pb-4">No order events are recorded yet.</Text>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>When</TableHeaderCell>
                  <TableHeaderCell>Event</TableHeaderCell>
                  <TableHeaderCell>Order status</TableHeaderCell>
                  <TableHeaderCell>By</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="tabular-nums">{formatBusinessDateTime(event.createdAt)}</TableCell>
                    <TableCell>{humanizeCode(event.eventType)}</TableCell>
                    <TableCell>
                      {event.fromStatus || event.toStatus
                        ? `${humanizeCode(event.fromStatus)} → ${humanizeCode(event.toStatus)}`
                        : "—"}
                    </TableCell>
                    <TableCell>{event.actorName ?? "Customer or system"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
