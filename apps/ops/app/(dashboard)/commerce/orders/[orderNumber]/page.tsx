import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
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
import { CancelOrderButton, ReceiveParcelButton, ResendRefundButton } from "@/components/commerce/order-actions";
import { RefundRequestForm } from "@/components/commerce/refund-request-form";
import { ShiprocketBooking } from "@/components/commerce/shiprocket-booking";
import { ShipmentStepActions } from "@/components/commerce/shipment-step-actions";
import { ShipmentUpdateForm, type ShipmentFormValue } from "@/components/commerce/shipment-update-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { formatBusinessDateTime } from "@/lib/business-date";
import { getCommerceOrderDetail, type CommerceOrderDetail } from "@/lib/commerce";
import { canCancelOrder, humanizeCode, type ShippingAddressView } from "@/lib/commerce-fulfilment";
import { CANCEL_REASON_MAX_LENGTH } from "@/lib/commerce-order-cancel";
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
      { label: "Packed", at: shipment.packedAt },
      { label: "Shipped", at: shipment.shippedAt },
      { label: "Out for delivery", at: shipment.outForDeliveryAt },
      { label: "Last failed attempt", at: shipment.lastDeliveryFailureAt },
      { label: "Delivered", at: shipment.deliveredAt },
      { label: "Returned to origin", at: shipment.rtoAt },
      { label: "Last updated", at: shipment.updatedAt },
    ].filter((milestone): milestone is { label: string; at: Date } => milestone.at !== null)
    : [];
  const formValue: ShipmentFormValue = {
    orderId: order.id,
    orderNumber: order.orderNumber,
    shipmentStatus: shipment?.status ?? null,
    courier: shipment?.courier ?? null,
    trackingNumber: shipment?.trackingNumber ?? null,
    trackingUrl: shipment?.trackingUrl ?? null,
    updatedAt: shipment?.updatedAt.toISOString() ?? null,
  };
  const isBeforeDispatch = canCancelOrder(order.status, shipment?.status ?? null);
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
            <HStack justify="between" gap={4} wrap="wrap">
              <Text type="supporting">Tracking link</Text>
              {shipment.trackingUrl ? (
                <Link href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-all">
                  {new URL(shipment.trackingUrl).hostname}
                </Link>
              ) : (
                <Text>Not entered</Text>
              )}
            </HStack>
            {shipment.status === "delivery_failed" && shipment.deliveryFailureReason ? (
              <DetailRow label="Why delivery failed" value={shipment.deliveryFailureReason} />
            ) : null}
            {milestones.map((milestone) => (
              <DetailRow key={milestone.label} label={milestone.label} value={formatBusinessDateTime(milestone.at)} />
            ))}
          </VStack>
        ) : (
          <Text as="p" color="secondary">No shipment has been recorded for this order yet.</Text>
        )}
        {detail.awaitsParcel ? (
          <VStack gap={2} align="start">
            <Text as="p">The parcel is on its way back. Record it when it arrives, so good bottles return to stock.</Text>
            <ReceiveParcelButton
              orderId={order.id}
              orderNumber={order.orderNumber}
              items={detail.items.map((item) => ({ ...item, orderItemId: item.id }))}
            />
          </VStack>
        ) : null}
        {order.status === "cancelled" ? (
          <Text as="p" color="secondary">This order is cancelled, so its shipment is closed.</Text>
        ) : (
          <>
            {detail.booking && shipment ? (
              <ShiprocketBooking
                key={shipment.updatedAt.toISOString()}
                orderId={order.id}
                orderNumber={order.orderNumber}
                status={shipment.status}
                updatedAt={shipment.updatedAt.toISOString()}
                booking={detail.booking}
              />
            ) : null}
            <ShipmentStepActions shipment={formValue} />
            <Heading level={3}>{isBeforeDispatch ? "Correct or cancel the shipment" : "Correct the shipment"}</Heading>
            {isBeforeDispatch ? (
              <Text as="p" type="supporting">
                Cancelling a shipment only undoes the packing or booking. The order stays open and can be packed again.
              </Text>
            ) : null}
            <ShipmentUpdateForm isCollapsible={false} shipment={formValue} />
          </>
        )}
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
  const { order, payment, items, events, shipmentHistory } = detail;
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
          <HStack align="center" gap={3} wrap="wrap">
            <Token size="sm" label={humanizeCode(order.status)} color="gray" />
            {payment && detail.canCancel ? (
              <CancelOrderButton
                orderId={order.id}
                orderNumber={order.orderNumber}
                shipmentUpdatedAt={detail.shipment?.updatedAt.toISOString() ?? null}
                bottles={items.reduce((total, item) => total + item.quantity, 0)}
                refundAmountMinor={payment.refundableAmountMinor}
                reasonMaxLength={CANCEL_REASON_MAX_LENGTH}
              />
            ) : null}
          </HStack>
        </HStack>
      </VStack>

      {payment?.refunds.some((refund) => refund.canResend) ? (
        <Banner
          status="warning"
          title="Cashfree has not confirmed a refund on this order"
          description="The customer may not have been paid back yet. Use Send again in the Payment section below; it cannot refund twice."
        />
      ) : null}

      {payment && order.status === "cancelled" && payment.refundableAmountMinor > 0 ? (
        <Banner
          status="warning"
          title={`${formatInr(payment.refundableAmountMinor)} of this cancelled order is not refunded`}
          description="An earlier refund failed or was never requested. Send it from the Payment section below."
        />
      ) : null}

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
            {order.status === "cancelled" && payment.refundableAmountMinor > 0 ? (
              <Banner
                status="warning"
                title="Refund the customer"
                description="This order is cancelled but its money is still here. Nothing will be sent."
              />
            ) : payment.hasUnconfirmedLatePayment ? (
              <Banner
                status="warning"
                title="Check this payment in Cashfree"
                description="Cashfree shows a payment made after this order closed, but does not call the order paid. Cashfree may be returning the money itself. If it is not, refund it from the Cashfree dashboard."
              />
            ) : null}
            <VStack gap={1}>
              <DetailRow label="Subtotal" value={formatInr(payment.subtotalAmountMinor)} />
              <DetailRow label="Shipping" value={formatInr(payment.shippingAmountMinor)} />
              <DetailRow label="Tax" value={formatInr(payment.taxAmountMinor)} />
              <DetailRow label="Discount" value={formatInr(payment.discountAmountMinor)} />
              <DetailRow label="Total" value={formatInr(payment.totalAmountMinor)} />
            </VStack>
            {payment.refunds.length > 0 ? (
              <VStack gap={2}>
                <Heading level={3}>Refunds</Heading>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Requested</TableHeaderCell>
                      <TableHeaderCell>Reason</TableHeaderCell>
                      <TableHeaderCell>Status</TableHeaderCell>
                      <TableHeaderCell className="text-right">Amount</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payment.refunds.map((refund) => (
                      <TableRow key={refund.id}>
                        <TableCell className="tabular-nums">{formatBusinessDateTime(refund.createdAt)}</TableCell>
                        <TableCell>{refund.reason}</TableCell>
                        <TableCell>
                          <VStack gap={1} align="start">
                            <Text>{refund.canResend ? "Not confirmed by Cashfree" : humanizeCode(refund.status)}</Text>
                            {refund.processedAt ? <Text type="supporting">{formatBusinessDateTime(refund.processedAt)}</Text> : null}
                            {refund.arn ? <Text type="supporting">Bank reference {refund.arn}</Text> : null}
                            {refund.canResend ? <ResendRefundButton refundId={refund.id} /> : null}
                          </VStack>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatInr(refund.amountMinor)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </VStack>
            ) : null}
            {payment.refundableAmountMinor > 0
              && (payment.paymentState === "paid" || payment.paymentState === "partially_refunded") ? (
                <RefundRequestForm
                  orderId={order.id}
                  requestKey={randomUUID()}
                  refundableAmountMinor={payment.refundableAmountMinor}
                />
              ) : null}
          </VStack>
        </Card>
      ) : null}

      {detail.returns.length > 0 ? (
        <Card>
          <VStack gap={3}>
            <Heading level={2}>Returns</Heading>
            {detail.returns.map((item) => (
              <DetailRow
                key={item.id}
                label={`${formatBusinessDateTime(item.requestedAt)} · ${item.bottles} ${item.bottles === 1 ? "bottle" : "bottles"} · ${item.reason}`}
                value={humanizeCode(item.status)}
              />
            ))}
            <Link href="/commerce/support" className="inline-flex min-h-11 items-center">Handle returns in Support</Link>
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

      <Card padding={0} className="overflow-hidden">
        <VStack gap={0}>
          <Heading level={2} className="p-4">Shipment history</Heading>
          {shipmentHistory.length === 0 ? (
            <Text as="p" color="secondary" className="px-4 pb-4">No shipment changes are recorded yet.</Text>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>When</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Courier · AWB</TableHeaderCell>
                  <TableHeaderCell>By</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shipmentHistory.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="tabular-nums">{formatBusinessDateTime(event.occurredAt)}</TableCell>
                    <TableCell>
                      {event.fromStatus && event.fromStatus !== event.toStatus
                        ? `${humanizeCode(event.fromStatus)} → ${humanizeCode(event.toStatus)}`
                        : humanizeCode(event.toStatus)}
                      {event.carrierStatusText ? <Text as="p" type="supporting">Courier says: {event.carrierStatusText}</Text> : null}
                    </TableCell>
                    <TableCell>{[event.courier, event.trackingNumber].filter(Boolean).join(" · ") || "—"}</TableCell>
                    <TableCell>{event.actorName ?? (event.source === "manual" ? "Staff" : "Courier update")}</TableCell>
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
