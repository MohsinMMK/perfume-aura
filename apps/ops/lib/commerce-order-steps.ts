/** Where an order is between payment and the customer's door, for the order page. Pure. */
import { isTrackedShipmentStatus, type OrderProgress } from "./commerce-fulfilment";
import { statusWord } from "./status-words";

export type OrderStep = {
  label: string;
  description?: string;
  status?: "success" | "warning" | "error";
};

const word = (status: Parameters<typeof statusWord<"shipment">>[1]) => statusWord("shipment", status).label;

/**
 * The five steps and the one being worked on; 5 means all are done. Null when
 * the order no longer moves: cancelled, or refunded before it left.
 * `paymentState` is null for viewers who may not see payments, and nothing
 * here hints at it for them.
 */
export function orderSteps(
  order: OrderProgress & Readonly<{ paymentState: string | null }>,
): { active: number; steps: OrderStep[] } | null {
  const { status, shipmentStatus } = order;
  const isPacked = shipmentStatus === "packed" || shipmentStatus === "booked";
  if (status === "cancelled") return null;
  if ((status === "confirmed" || status === "processing") && !order.canSend) return null;

  const paid: OrderStep = { label: "Paid" };
  if (order.paymentState === "refunded" || order.paymentState === "partially_refunded") {
    paid.description = statusWord("orderPayment", order.paymentState).label;
    paid.status = "warning";
  }
  const packed: OrderStep = { label: word("packed") };
  const courier: OrderStep = { label: "With courier" };
  const out: OrderStep = { label: word("out_for_delivery") };
  const delivered: OrderStep = { label: word("delivered") };
  const at = (active: number) => ({ active, steps: [paid, packed, courier, out, delivered] });

  if (status === "pending") {
    paid.description = statusWord("order", "pending").label;
    return at(0);
  }
  if (status === "delivered") return at(5);
  if (status === "returned") {
    delivered.label = order.awaitsParcel ? word("rto") : statusWord("order", "returned").label;
    delivered.status = "warning";
    return at(4);
  }
  if (status === "shipped") {
    const parcel = shipmentStatus && isTrackedShipmentStatus(shipmentStatus) ? shipmentStatus : "shipped";
    if (parcel === "delivery_failed") {
      out.description = word("delivery_failed");
      out.status = "error";
      return at(3);
    }
    return at(parcel === "out_for_delivery" ? 4 : 3);
  }
  if (!isPacked) return at(1);
  if (shipmentStatus === "booked") courier.description = word("booked");
  return at(2);
}
