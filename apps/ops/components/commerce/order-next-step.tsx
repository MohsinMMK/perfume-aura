import { Button } from "@astryxdesign/core/Button";
import { nextOrderStep } from "@/lib/commerce-fulfilment";
import type { CommerceOrderRow } from "@/lib/commerce-order-list";
import { ShipmentStepActions } from "./shipment-step-actions";

/** A row's single next action: saved here when it is one step, else on the order page. */
export function OrderNextStep({
  order,
  canShip,
}: Readonly<{ order: CommerceOrderRow; canShip: boolean }>) {
  const next = nextOrderStep(order);
  if (!next || (next.kind === "shipment" && !canShip)) return null;
  if (next.kind === "order") {
    return (
      <Button
        label={next.label}
        aria-label={`${next.label}, order ${order.orderNumber}`}
        href={`/commerce/orders/${encodeURIComponent(order.orderNumber)}`}
        variant="secondary"
        className="min-h-11"
      />
    );
  }
  return (
    <ShipmentStepActions
      steps={[next.step]}
      shipment={{
        orderId: order.id,
        orderNumber: order.orderNumber,
        shipmentStatus: order.shipmentStatus,
        courier: order.courier,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        updatedAt: order.shipmentUpdatedAt?.toISOString() ?? null,
      }}
    />
  );
}
