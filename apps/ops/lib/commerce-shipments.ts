/**
 * Shipment write path for Ops. Callers authorize first: the exported server
 * actions in `commerce.ts` require `commerce.shipments.update`, validate the
 * form, then call these functions with the signed-in actor. This module is not
 * a "use server" file, so nothing here is reachable from a browser directly.
 */
import { randomUUID } from "node:crypto";
import {
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  db,
  eq,
  notificationOutbox,
  opsAuditEvents,
  shipments,
  sql,
} from "@perfume-aura/db";
import { z } from "zod";
import {
  canClearShipmentTracking,
  canTransitionShipment,
  mergeShipmentTracking,
  missingTrackingFields,
  SHIPMENT_STATUSES,
  TRACKING_REQUIRED_MESSAGE,
  type ShipmentStatus,
} from "./commerce-fulfilment";
import { safeAuditMetadata } from "./ops-audit";

const optionalText = z.string().trim().max(160).optional();

export const shipmentUpdateSchema = z.object({
  orderId: z.string().uuid(),
  status: z.enum(SHIPMENT_STATUSES),
  courier: optionalText,
  trackingNumber: optionalText,
});

export type ShipmentUpdateInput = z.infer<typeof shipmentUpdateSchema>;

export const shipmentTrackingClearSchema = z.object({
  orderId: z.string().uuid(),
});

export type ShipmentTrackingClearInput = z.infer<typeof shipmentTrackingClearSchema>;

export function readShipmentUpdateForm(formData: FormData) {
  return {
    orderId: formData.get("orderId"),
    status: formData.get("status"),
    courier: String(formData.get("courier") ?? "").trim() || undefined,
    trackingNumber: String(formData.get("trackingNumber") ?? "").trim() || undefined,
  };
}

type ShipmentField = "courier" | "trackingNumber" | "status";

/**
 * A refusal staff can act on. Its message is safe to show in the form; any
 * other error stays generic.
 */
export class ShipmentUpdateError extends Error {
  constructor(
    message: string,
    readonly fields: readonly ShipmentField[] = [],
    /** Short text shown beside each named field; the message is shown once. */
    readonly fieldMessage: string = message,
  ) {
    super(message);
    this.name = "ShipmentUpdateError";
  }
}

export type ShipmentChangeOutcome = { changed: boolean };

const SHIPMENT_TARGET = "commerce_shipment";

const orderTransitionSources = {
  booked: ["confirmed", "processing"],
  shipped: ["confirmed", "processing", "shipped"],
  delivered: ["shipped", "delivered"],
  rto: ["shipped", "delivered", "returned"],
} as const;

const orderTransition = {
  booked: { status: "processing", eventType: "shipment_booked" },
  shipped: { status: "shipped", eventType: "shipped" },
  delivered: { status: "delivered", eventType: "delivered" },
  rto: { status: "returned", eventType: "returned" },
} as const;

function hasKey<T extends object>(record: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(record, key);
}

/**
 * Saves a shipment status and courier/AWB. A blank courier or AWB keeps the
 * saved value; shipped, delivered and RTO need both. Every change writes an
 * `ops_audit_events` row in the same transaction.
 */
export async function applyShipmentUpdate(
  input: ShipmentUpdateInput,
  actorUserId: string,
): Promise<ShipmentChangeOutcome> {
  return db.transaction(async (transaction) => {
    const [order] = await transaction.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      status: commerceOrders.status,
      paymentState: commerceOrders.paymentState,
    }).from(commerceOrders).where(eq(commerceOrders.id, input.orderId)).for("update").limit(1);
    if (!order) throw new ShipmentUpdateError("Order was not found.");
    const [shipment] = await transaction.select({
      id: shipments.id,
      status: shipments.status,
      courier: shipments.courier,
      trackingNumber: shipments.trackingNumber,
    }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);

    const fromStatus: ShipmentStatus | null = shipment?.status ?? null;
    if (fromStatus && !canTransitionShipment(fromStatus, input.status)) {
      throw new ShipmentUpdateError(
        `Shipment cannot move from ${fromStatus} to ${input.status}.`,
        ["status"],
      );
    }

    const tracking = mergeShipmentTracking(shipment ?? null, input);
    const missing = missingTrackingFields(input.status, tracking);
    if (missing.length > 0) {
      throw new ShipmentUpdateError(TRACKING_REQUIRED_MESSAGE, missing, "Required once shipped, delivered or returned.");
    }

    if (hasKey(orderTransitionSources, input.status)) {
      if (order.paymentState !== "paid") {
        throw new ShipmentUpdateError("Only a paid order can enter fulfilment.", ["status"]);
      }
      const allowedSources: readonly string[] = orderTransitionSources[input.status];
      if (!allowedSources.includes(order.status)) {
        throw new ShipmentUpdateError(
          `Order status ${order.status} does not permit a ${input.status} shipment.`,
          ["status"],
        );
      }
    }

    const statusChanged = fromStatus !== input.status;
    const courierChanged = (shipment?.courier ?? null) !== tracking.courier;
    const trackingNumberChanged = (shipment?.trackingNumber ?? null) !== tracking.trackingNumber;
    const shipmentChanged = !shipment || statusChanged || courierChanged || trackingNumberChanged;
    const now = new Date();

    let shipmentId = shipment?.id ?? null;
    if (shipmentChanged) {
      const values = {
        status: input.status,
        courier: tracking.courier,
        trackingNumber: tracking.trackingNumber,
        // Milestone times record the transition, not a later correction.
        shippedAt: statusChanged && input.status === "shipped" ? now : undefined,
        deliveredAt: statusChanged && input.status === "delivered" ? now : undefined,
        rtoAt: statusChanged && input.status === "rto" ? now : undefined,
        updatedAt: now,
      };
      if (shipment) {
        await transaction.update(shipments).set(values).where(eq(shipments.id, shipment.id));
      } else {
        const [created] = await transaction.insert(shipments)
          .values({ orderId: order.id, ...values })
          .returning({ id: shipments.id });
        if (!created) throw new Error("Shipment could not be created");
        shipmentId = created.id;
      }
    }

    if (shipmentId && (statusChanged || !shipment)) {
      await transaction.insert(opsAuditEvents).values({
        id: randomUUID(),
        actorUserId,
        action: input.status === "cancelled"
          ? "commerce.shipment.cancelled"
          : "commerce.shipment.status_updated",
        targetType: SHIPMENT_TARGET,
        targetId: shipmentId,
        metadata: safeAuditMetadata({
          order_number: order.orderNumber,
          from_status: fromStatus,
          to_status: input.status,
        }),
      });
    }
    if (shipmentId && (courierChanged || trackingNumberChanged)) {
      await transaction.insert(opsAuditEvents).values({
        id: randomUUID(),
        actorUserId,
        action: "commerce.shipment.tracking_updated",
        targetType: SHIPMENT_TARGET,
        targetId: shipmentId,
        metadata: safeAuditMetadata({
          order_number: order.orderNumber,
          status: input.status,
          from_courier: shipment?.courier ?? null,
          to_courier: tracking.courier,
          from_tracking_number: shipment?.trackingNumber ?? null,
          to_tracking_number: tracking.trackingNumber,
        }),
      });
    }

    const transition = hasKey(orderTransition, input.status) ? orderTransition[input.status] : null;
    if (transition && order.status !== transition.status) {
      await transaction.update(commerceOrders).set({ status: transition.status, updatedAt: now }).where(eq(commerceOrders.id, order.id));
      const [orderEvent] = await transaction.insert(commerceOrderEvents).values({
        orderId: order.id,
        eventType: transition.eventType,
        fromStatus: order.status,
        toStatus: transition.status,
        idempotencyKey: `shipment:${order.id}:${input.status}`,
        actorId: actorUserId,
      }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
      if (orderEvent && (input.status === "shipped" || input.status === "delivered")) {
        await transaction.insert(notificationOutbox).values({
          orderEventId: orderEvent.id,
          kind: input.status === "shipped" ? "order_shipped" : "order_delivered",
        }).onConflictDoNothing();
      }
    }
    if (input.status === "delivered" && statusChanged) {
      await transaction
        .update(commerceOrderItems)
        .set({ fulfilledQuantity: sql`${commerceOrderItems.quantity}` })
        .where(eq(commerceOrderItems.orderId, order.id));
    }
    return { changed: shipmentChanged };
  });
}

/**
 * Deliberately removes courier and AWB, only before the parcel has shipped.
 * The removed values are kept in the audit row.
 */
export async function clearShipmentTracking(
  input: ShipmentTrackingClearInput,
  actorUserId: string,
): Promise<ShipmentChangeOutcome> {
  return db.transaction(async (transaction) => {
    const [order] = await transaction.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
    }).from(commerceOrders).where(eq(commerceOrders.id, input.orderId)).for("update").limit(1);
    if (!order) throw new ShipmentUpdateError("Order was not found.");
    const [shipment] = await transaction.select({
      id: shipments.id,
      status: shipments.status,
      courier: shipments.courier,
      trackingNumber: shipments.trackingNumber,
    }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
    if (!shipment) throw new ShipmentUpdateError("This order has no shipment yet.");
    if (!canClearShipmentTracking(shipment.status)) {
      throw new ShipmentUpdateError(
        "Courier and tracking number cannot be cleared once the shipment has shipped.",
        ["courier", "trackingNumber"],
        "Can no longer be cleared.",
      );
    }
    if (!shipment.courier && !shipment.trackingNumber) {
      throw new ShipmentUpdateError("No courier or tracking number is saved.");
    }

    await transaction.update(shipments).set({
      courier: null,
      trackingNumber: null,
      updatedAt: new Date(),
    }).where(eq(shipments.id, shipment.id));
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.shipment.tracking_cleared",
      targetType: SHIPMENT_TARGET,
      targetId: shipment.id,
      metadata: safeAuditMetadata({
        order_number: order.orderNumber,
        status: shipment.status,
        from_courier: shipment.courier,
        from_tracking_number: shipment.trackingNumber,
      }),
    });
    return { changed: true };
  });
}
