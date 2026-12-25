import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Step, Stepper } from "@astryxdesign/core/Stepper";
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
import { CancelOrderButton, ReceiveParcelButton, ResendRefundButton, SendOrderAgainButton } from "@/components/commerce/order-actions";
import { RefundRequestForm } from "@/components/commerce/refund-request-form";
import { ShiprocketBooking } from "@/components/commerce/shiprocket-booking";
import { ShipmentStepActions } from "@/components/commerce/shipment-step-actions";
import { ShipmentUpdateForm, type ShipmentFormValue } from "@/components/commerce/shipment-update-form";
import { DbUnavailableState } from "@/components/db-empty-state";
import { PageBreadcrumbs } from "@/components/page-breadcrumbs";
import { PageHeader } from "@/components/page-header";
import { formatBusinessDateTime } from "@/lib/business-date";
import { getCommerceOrderDetail, type CommerceOrderDetail } from "@/lib/commerce";
import {
  canCancelOrder,
  nextOrderStep,
  nextShipmentSteps,
  orderPaymentWord,
  orderStatusWord,
  type OrderNextStep,
  type ShippingAddressView,
} from "@/lib/commerce-fulfilment";
import { CANCEL_REASON_MAX_LENGTH } from "@/lib/commerce-order-cancel";
import { ORDER_EMAIL_WORDS } from "@/lib/commerce-order-history";
import { orderSteps } from "@/lib/commerce-order-steps";
import { safeDbQuery } from "@/lib/db-safe";
import { formatInr } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import { requireCapability } from "@/lib/session";
import { statusWord } from "@/lib/status-words";
import { formatVolume } from "@/lib/volume";

export const dynamic = "force-dynamic";

type Params = Readonly<{ params: Promise<{ orderNumber: string }> }>;

export async function generateMetadata({ params }: Params) {
  return { title: (await params).orderNumber };
}

const countOf = (quantity: number, one: string, many: string) => `${quantity} ${quantity === 1 ? one : many}`;

function addressLines(address: ShippingAddressView): string[] {
  const cityLine = [address.city, address.state].filter(Boolean).join(", ");
  return [
    address.addressLine1,
    address.addressLine2,
    address.landmark ? `Landmark: ${address.landmark}` : null,
    [cityLine, address.postalCode].filter(Boolean).join(" ") || null,
  ].filter((line): line is string => Boolean(line));
}

function shipmentFormValue({ order, shipment }: CommerceOrderDetail): ShipmentFormValue {
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    shipmentStatus: shipment?.status ?? null,
    courier: shipment?.courier ?? null,
    trackingNumber: shipment?.trackingNumber ?? null,
    trackingUrl: shipment?.trackingUrl ?? null,
    updatedAt: shipment?.updatedAt.toISOString() ?? null,
  };
}

/** Why nothing is left to do, in one sentence. */
function closedMessage({ order, canSend }: CommerceOrderDetail): string {
  if (order.status === "pending") return "The customer has not paid yet. Do not pack this order. It closes by itself if it is not paid in time.";
  if (order.status === "cancelled") return "This order is cancelled. Do not send anything.";
  if (order.status === "delivered") return "The customer has the parcel. Nothing is left to do.";
  if (order.status === "returned") return "The parcel is back at the shop. Nothing is left to do.";
  return canSend ? "Nothing is left to do." : "Do not send this order.";
}

/** The page's one main action. Everything else sits in its own section below. */
function NextAction({
  detail,
  next,
  canShip,
}: Readonly<{ detail: CommerceOrderDetail; next: OrderNextStep | null; canShip: boolean }>) {
  if (next?.kind === "order" && next.task === "refund") {
    return (
      <HStack gap={4} align="center" wrap="wrap">
        <Text as="p">
          {detail.payment?.hasUnconfirmedLatePayment
            ? "The customer may have paid after this order closed. Check it in Cashfree."
            : "The customer's money still needs to go back."}
        </Text>
        <Button label={detail.payment?.hasUnconfirmedLatePayment ? "Go to payment" : "Go to refund"} href="#payment" variant="primary" className="min-h-11" />
      </HStack>
    );
  }
  if (next?.kind === "order" && next.task === "cancel") {
    return <Text as="p">Do not send this order: the customer is getting all of the money back. Press Cancel order at the top of the page to put its bottles back in stock.</Text>;
  }
  if (canShip && detail.canSendAgain && detail.shipment) {
    return (
      <HStack gap={4} align="center" wrap="wrap">
        <Text as="p">The parcel is back at the shop. Refund the customer, or send it again if they still want it.</Text>
        <SendOrderAgainButton
          orderId={detail.order.id}
          orderNumber={detail.order.orderNumber}
          shipmentUpdatedAt={detail.shipment.updatedAt.toISOString()}
          bottles={detail.items.reduce((total, item) => total + item.quantity, 0)}
        />
      </HStack>
    );
  }
  if (!next || !canShip) return <Text as="p" color="secondary">{closedMessage(detail)}</Text>;
  const shipment = shipmentFormValue(detail);
  if (next.kind === "shipment") return <ShipmentStepActions shipment={shipment} steps={[next.step]} isMainAction />;
  if (next.task === "receive") {
    return (
      <HStack gap={4} align="center" wrap="wrap">
        <Text as="p">The parcel is coming back. When it arrives, count the bottles you can sell again.</Text>
        <ReceiveParcelButton
          orderId={detail.order.id}
          orderNumber={detail.order.orderNumber}
          items={detail.items.map((item) => ({ ...item, orderItemId: item.id }))}
        />
      </HStack>
    );
  }
  if (next.task === "problem") {
    return (
      <VStack gap={3}>
        <Text as="p">
          The parcel could not be delivered{detail.shipment?.deliveryFailureReason ? `: ${detail.shipment.deliveryFailureReason}` : "."}
        </Text>
        <Text as="p" color="secondary">Call the customer, then choose what happens next.</Text>
        <ShipmentStepActions shipment={shipment} />
      </VStack>
    );
  }
  return detail.booking ? (
    <HStack gap={4} align="center" wrap="wrap">
      <Text as="p">The parcel is packed. Book a courier to collect it.</Text>
      <Button label="Book courier" href="#delivery" variant="primary" className="min-h-11" />
    </HStack>
  ) : (
    <ShipmentStepActions shipment={shipment} steps={["booked"]} isMainAction />
  );
}

function ItemsSection({ detail, canOpenPerfume, canOpenInvoice }: Readonly<{
  detail: CommerceOrderDetail;
  canOpenPerfume: boolean;
  canOpenInvoice: boolean;
}>) {
  const { items, invoice } = detail;
  const hasPrices = detail.payment !== null;
  const name = (item: CommerceOrderDetail["items"][number]) => (canOpenPerfume && item.productId ? (
    <Link href={`/products/${item.productId}`} className="inline-flex min-h-11 items-center">{item.productName}</Link>
  ) : (
    <Text weight="medium">{item.productName}</Text>
  ));
  return (
    <SectionCard
      title="Items"
      actions={invoice && canOpenInvoice ? (
        <Link href={`/invoices/${invoice.id}`} className="inline-flex min-h-11 items-center">
          {invoice.number ? `Invoice ${invoice.number}` : "Open invoice"}
        </Link>
      ) : null}
    >
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell>Perfume</TableHeaderCell>
              <TableHeaderCell className="text-right">Size</TableHeaderCell>
              <TableHeaderCell className="text-right">Bottles</TableHeaderCell>
              {hasPrices ? <TableHeaderCell className="text-right">Price each</TableHeaderCell> : null}
              {hasPrices ? <TableHeaderCell className="text-right">Total</TableHeaderCell> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>{name(item)}</TableCell>
                <TableCell className="text-right tabular-nums">{item.sizeMl} ml</TableCell>
                <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                {item.unitPriceAmountMinor === null ? null : <TableCell className="text-right tabular-nums">{formatInr(item.unitPriceAmountMinor)}</TableCell>}
                {item.lineTotalAmountMinor === null ? null : <TableCell className="text-right tabular-nums">{formatInr(item.lineTotalAmountMinor)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="md:hidden">
        <List hasDividers>
          {items.map((item) => (
            <ListItem
              key={item.id}
              label={name(item)}
              description={`${item.sizeMl} ml · ${countOf(item.quantity, "bottle", "bottles")}`}
              endContent={item.lineTotalAmountMinor === null ? null : <Text hasTabularNumbers>{formatInr(item.lineTotalAmountMinor)}</Text>}
            />
          ))}
        </List>
      </div>
    </SectionCard>
  );
}

function DeliverySection({ detail, next, canShip }: Readonly<{
  detail: CommerceOrderDetail;
  next: OrderNextStep | null;
  canShip: boolean;
}>) {
  const { order, shipment } = detail;
  const formValue = shipmentFormValue(detail);
  const canChange = canShip && (detail.canSend || (shipment !== null && !["pending", "cancelled"].includes(order.status)));
  const shownAbove = next?.kind === "shipment"
    ? [next.step]
    : shipment?.status === "delivery_failed" ? nextShipmentSteps("delivery_failed") : detail.booking ? [] : ["booked"];
  const isBeforeDispatch = canCancelOrder(order.status, shipment?.status ?? null);
  const otherSteps = canChange && (detail.canSend || !isBeforeDispatch)
    ? nextShipmentSteps(shipment?.status ?? null).filter((step) => !(shownAbove as readonly string[]).includes(step))
    : [];
  return (
    <div id="delivery" className="scroll-mt-24">
      <SectionCard
        title="Delivery"
        padded
        actions={canChange && shipment ? (
          <FormDialog
            label="Correct details"
            title={`Correct the parcel · ${order.orderNumber}`}
            {...(isBeforeDispatch ? { subtitle: "Choose Cancelled to undo the packing. The order stays open and can be packed again." } : {})}
          >
            <ShipmentUpdateForm shipment={formValue} />
          </FormDialog>
        ) : null}
      >
        <VStack gap={4}>
          {shipment ? (
            <MetadataList>
              <MetadataListItem label="Parcel"><StatusText status={statusWord("shipment", shipment.status)} /></MetadataListItem>
              <MetadataListItem label="Courier">{shipment.courier ?? "Not chosen yet"}</MetadataListItem>
              <MetadataListItem label="Tracking number">{shipment.trackingNumber ?? "None yet"}</MetadataListItem>
              {shipment.trackingUrl ? (
                <MetadataListItem label="Tracking page">
                  <Link href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-all">
                    {new URL(shipment.trackingUrl).hostname}
                  </Link>
                </MetadataListItem>
              ) : null}
              {shipment.status === "delivery_failed" && shipment.deliveryFailureReason ? (
                <MetadataListItem label="Why it failed">{shipment.deliveryFailureReason}</MetadataListItem>
              ) : null}
            </MetadataList>
          ) : (
            <Text as="p" color="secondary">Nothing is packed yet.</Text>
          )}
          {canChange && detail.booking && shipment ? (
            <ShiprocketBooking
              key={shipment.updatedAt.toISOString()}
              orderId={order.id}
              orderNumber={order.orderNumber}
              status={shipment.status}
              updatedAt={shipment.updatedAt.toISOString()}
              booking={detail.booking}
            />
          ) : null}
          {otherSteps.length > 0 ? (
            <VStack gap={2}>
              <Text as="p" weight="medium">Something else happened?</Text>
              <ShipmentStepActions shipment={formValue} steps={otherSteps} />
            </VStack>
          ) : null}
        </VStack>
      </SectionCard>
    </div>
  );
}

function MaterialsSection({ materials, isCostVisible }: Readonly<{
  materials: CommerceOrderDetail["materials"];
  isCostVisible: boolean;
}>) {
  const shelf = materials?.bottles.filter((bottle) => bottle.fromShelf > 0) ?? [];
  return (
    <SectionCard title="Made from" padded>
      {materials ? (
        <MetadataList>
          {materials.oil.map((oil) => (
            <MetadataListItem key={oil.productId} label={`${oil.productName} oil`}>{formatVolume(oil.ml)}</MetadataListItem>
          ))}
          {materials.baseMl > 0 ? <MetadataListItem label="Base">{formatVolume(materials.baseMl)}</MetadataListItem> : null}
          {materials.packaging.map((item) => (
            <MetadataListItem key={`${item.kind}-${item.name}`} label={item.name}>
              {item.kind === "box" ? countOf(item.quantity, "box", "boxes") : countOf(item.quantity, "empty bottle", "empty bottles")}
            </MetadataListItem>
          ))}
          {shelf.map((bottle) => (
            <MetadataListItem key={bottle.variantId} label={`${bottle.productName} ${bottle.sizeMl} ml`}>
              {countOf(bottle.fromShelf, "ready bottle", "ready bottles")}
            </MetadataListItem>
          ))}
          {materials.returnedToStock > 0 ? (
            <MetadataListItem label="Put back in stock">{countOf(materials.returnedToStock, "bottle", "bottles")}</MetadataListItem>
          ) : null}
          {isCostVisible ? (
            <MetadataListItem label="Cost of the bottles">
              {materials.costMinor === null ? "Not known" : formatInr(materials.costMinor)}
            </MetadataListItem>
          ) : null}
        </MetadataList>
      ) : (
        <Text as="p" color="secondary">Nothing has left your stock for this order.</Text>
      )}
    </SectionCard>
  );
}

function PaymentSection({ orderId, payment, refund }: Readonly<{
  orderId: string;
  refund: Pick<CommerceOrderDetail, "isRefundDue" | "isRefundOnItsWay">;
  payment: NonNullable<CommerceOrderDetail["payment"]>;
}>) {
  const canRefund = payment.refundableAmountMinor > 0
    && (payment.paymentState === "paid" || payment.paymentState === "partially_refunded");
  return (
    <div id="payment" className="scroll-mt-24">
      <SectionCard
        title="Payment and refunds"
        padded
        actions={canRefund ? (
          <FormDialog label="Refund" title="Refund the customer" subtitle="The money goes back through Cashfree.">
            <RefundRequestForm
              orderId={orderId}
              requestKey={randomUUID()}
              refundableAmountMinor={payment.refundableAmountMinor}
            />
          </FormDialog>
        ) : null}
      >
        <VStack gap={4}>
          {payment.hasUnconfirmedLatePayment ? (
            <Banner
              status="warning"
              title="Check this payment in Cashfree"
              description="Cashfree shows a payment made after this order closed, but does not call the order paid. Cashfree may be returning the money itself. If it is not, refund it from the Cashfree dashboard."
            />
          ) : null}
          {payment.hasSecondPayment ? (
            <Banner
              status="warning"
              title="The customer paid twice"
              description="Cashfree took a second payment for this order. It normally sends a second payment back by itself: check in the Cashfree dashboard that it did, and refund it there if not. The Refund button here gives back the money for the order, not the second payment."
            />
          ) : null}
          <MetadataList>
            <MetadataListItem label="Payment">
              {payment.paymentState ? <StatusText status={orderPaymentWord({ ...refund, paymentState: payment.paymentState })} /> : "Not known"}
            </MetadataListItem>
            <MetadataListItem label="Items">{formatInr(payment.subtotalAmountMinor)}</MetadataListItem>
            <MetadataListItem label="Delivery charge">{formatInr(payment.shippingAmountMinor)}</MetadataListItem>
            {payment.taxAmountMinor > 0 ? <MetadataListItem label="Tax">{formatInr(payment.taxAmountMinor)}</MetadataListItem> : null}
            {payment.discountAmountMinor > 0 ? <MetadataListItem label="Discount">−{formatInr(payment.discountAmountMinor)}</MetadataListItem> : null}
            <MetadataListItem label="Total"><Text weight="semibold" hasTabularNumbers>{formatInr(payment.totalAmountMinor)}</Text></MetadataListItem>
          </MetadataList>
          {payment.refunds.length > 0 ? (
            <List hasDividers edge="flush" header={<Heading level={3}>Refunds</Heading>}>
              {payment.refunds.map((refund) => (
                <ListItem
                  key={refund.id}
                  align="start"
                  label={(
                    <HStack gap={3} wrap="wrap">
                      <Text weight="medium" hasTabularNumbers>{formatInr(refund.amountMinor)}</Text>
                      {refund.canResend
                        ? <StatusText label="Not confirmed by Cashfree" tone="warning" />
                        : <StatusText status={statusWord("refund", refund.status as "requested")} />}
                    </HStack>
                  )}
                  description={(
                    <VStack gap={0.5}>
                      <Text type="supporting">{refund.reason}</Text>
                      <Text type="supporting">
                        {formatBusinessDateTime(refund.processedAt ?? refund.createdAt)}
                        {refund.arn ? ` · Bank reference ${refund.arn}` : ""}
                      </Text>
                    </VStack>
                  )}
                  endContent={refund.canResend ? <ResendRefundButton refundId={refund.id} /> : null}
                />
              ))}
            </List>
          ) : null}
        </VStack>
      </SectionCard>
    </div>
  );
}

export default async function CommerceOrderDetailPage({
  params,
}: Params) {
  const session = await requireCapability("commerce.view", { redirectToLogin: true });
  const { role } = session.user;
  const { orderNumber } = await params;
  const result = await safeDbQuery(() => getCommerceOrderDetail(orderNumber));
  if (result.error) return <DbUnavailableState message={result.error} />;
  if (!result.data) notFound();
  const detail = result.data;
  const { order, payment, items } = detail;
  const address = order.shippingAddress;
  const canShip = hasOpsCapability(role, "commerce.shipments.update");
  const progress = {
    status: order.status,
    shipmentStatus: detail.shipment?.status ?? null,
    canSend: detail.canSend,
    awaitsParcel: detail.awaitsParcel,
  };
  const next = nextOrderStep({ ...progress, isRefundDue: detail.isRefundDue });
  const stepper = orderSteps({ ...progress, paymentState: payment?.paymentState ?? null });

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader
        breadcrumbs={<PageBreadcrumbs items={[{ label: "Online orders", href: "/commerce/orders" }, { label: order.orderNumber }]} />}
        title={order.orderNumber}
        status={<StatusText status={orderStatusWord(progress)} />}
        description={[
          [address.recipientName, address.city].filter(Boolean).join(", "),
          `Ordered ${formatBusinessDateTime(order.placedAt)}`,
        ].filter(Boolean).join(" · ")}
        actions={payment && detail.canCancel ? (
          <CancelOrderButton
            orderId={order.id}
            orderNumber={order.orderNumber}
            shipmentUpdatedAt={detail.shipment?.updatedAt.toISOString() ?? null}
            bottles={items.reduce((total, item) => total + item.quantity, 0)}
            refundAmountMinor={payment.refundableAmountMinor}
            reasonMaxLength={CANCEL_REASON_MAX_LENGTH}
          />
        ) : null}
      />

      {payment?.refunds.some((refund) => refund.canResend) ? (
        <Banner
          status="warning"
          title="Cashfree has not confirmed a refund on this order"
          description="The customer may not have been paid back yet. Press Send again under Payment and refunds. It cannot refund twice."
        />
      ) : null}
      {payment && order.status === "cancelled" && payment.refundableAmountMinor > 0 ? (
        <Banner
          status="warning"
          title={`${formatInr(payment.refundableAmountMinor)} of this cancelled order is not refunded`}
          description="An earlier refund failed or was never sent."
        />
      ) : null}

      <Card>
        <VStack gap={5}>
          {stepper ? (
            <Stepper
              label="Order progress"
              activeStep={stepper.active}
              horizontalOptions={{ minimumStepWidth: 112, collapsedVariant: "withLabel" }}
            >
              {stepper.steps.map((step, index) => <Step key={step.label} step={index} {...step} />)}
            </Stepper>
          ) : null}
          <NextAction detail={detail} next={next} canShip={canShip} />
        </VStack>
      </Card>

      <ItemsSection
        detail={detail}
        canOpenPerfume={hasOpsCapability(role, "catalog.view")}
        canOpenInvoice={hasOpsCapability(role, "invoices.view")}
      />

      <Grid columns={{ minWidth: 340, max: 2 }} gap={6} align="start">
        <DeliverySection detail={detail} next={next} canShip={canShip} />
        <SectionCard title="Deliver to" padded>
          <VStack gap={1}>
            <Text weight="medium">{address.recipientName ?? "No name given"}</Text>
            {addressLines(address).map((line) => <Text key={line} as="p">{line}</Text>)}
            {[address.phone, address.alternatePhone].filter((phone) => phone !== null).map((phone) => (
              <Link key={phone} href={`tel:${phone}`} className="inline-flex min-h-11 items-center">{phone}</Link>
            ))}
            {order.guestEmail ? <Text as="p" color="secondary">{order.guestEmail}</Text> : null}
            {order.isAccountOrder ? <Text as="p" color="secondary">Ordered with a website account</Text> : null}
          </VStack>
        </SectionCard>
        <MaterialsSection materials={detail.materials} isCostVisible={hasOpsCapability(role, "stock.view-cost")} />
        {payment ? <PaymentSection orderId={order.id} payment={payment} refund={detail} /> : null}
      </Grid>

      {detail.returns.length > 0 ? (
        <SectionCard
          title="Returns"
          actions={hasOpsCapability(role, "commerce.support.manage") ? (
            <Link href="/commerce/support?tab=returns" className="inline-flex min-h-11 items-center">Open returns</Link>
          ) : null}
        >
          <List hasDividers>
            {detail.returns.map((item) => (
              <ListItem
                key={item.id}
                label={`${countOf(item.bottles, "bottle", "bottles")}: ${item.reason}`}
                description={formatBusinessDateTime(item.requestedAt)}
                endContent={<StatusText status={statusWord("customerReturn", item.status as "requested")} />}
              />
            ))}
          </List>
        </SectionCard>
      ) : null}

      {detail.emails.length > 0 ? (
        <SectionCard title="Emails to the customer">
          <List hasDividers>
            {detail.emails.map((email) => (
              <ListItem
                key={email.id}
                label={ORDER_EMAIL_WORDS[email.kind] ?? "Order update"}
                description={formatBusinessDateTime(email.at)}
                endContent={<StatusText status={statusWord("email", email.status)} />}
              />
            ))}
          </List>
        </SectionCard>
      ) : null}

      <SectionCard title="History" padded={detail.history.length === 0}>
        {detail.history.length === 0 ? (
          <Text as="p" color="secondary">Nothing has happened yet.</Text>
        ) : (
          <List hasDividers>
            {detail.history.map((line) => (
              <ListItem
                key={line.id}
                align="start"
                label={line.text}
                description={(
                  <VStack gap={0.5}>
                    {line.detail ? <Text type="supporting">{line.detail}</Text> : null}
                    <Text type="supporting">{formatBusinessDateTime(line.at)} · {line.by}</Text>
                  </VStack>
                )}
              />
            ))}
          </List>
        )}
      </SectionCard>
    </VStack>
  );
}
