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
import { actionError, actionOk, type ActionResult } from "./action-result";
import {
  canClearShipmentTracking,
  canStaffSetShipmentStatus,
  mergeShipmentTracking,
  missingTrackingFields,
  SHIPMENT_STATUSES,
  TRACKING_REQUIRED_MESSAGE,
  type ShipmentStatus,
} from "./commerce-fulfilment";
import { safeAuditMetadata } from "./ops-audit";

const optionalText = z.string().trim().max(160).optional();

/**
 * The saved shipment's `updated_at` when the form was rendered (ISO 8601), or
 * absent when there was no shipment yet. A save from an older render is
 * refused so it cannot restore values a colleague has since changed.
 */
const expectedUpdatedAt = z.string().datetime().optional();

export const shipmentUpdateSchema = z.object({
  orderId: z.string().uuid(),
  status: z.enum(SHIPMENT_STATUSES),
  courier: optionalText,
  trackingNumber: optionalText,
  expectedUpdatedAt,
});

export type ShipmentUpdateInput = z.infer<typeof shipmentUpdateSchema>;

export const shipmentTrackingClearSchema = z.object({
  orderId: z.string().uuid(),
  expectedUpdatedAt,
});

export type ShipmentTrackingClearInput = z.infer<typeof shipmentTrackingClearSchema>;

export function readShipmentUpdateForm(formData: FormData) {
  return {
    orderId: formData.get("orderId"),
    status: formData.get("status"),
    courier: String(formData.get("courier") ?? "").trim() || undefined,
    trackingNumber: String(formData.get("trackingNumber") ?? "").trim() || undefined,
    expectedUpdatedAt: readExpectedUpdatedAt(formData),
  };
}

export function readShipmentTrackingClearForm(formData: FormData) {
  return {
    orderId: formData.get("orderId"),
    expectedUpdatedAt: readExpectedUpdatedAt(formData),
  };
}

function readExpectedUpdatedAt(formData: FormData) {
  return String(formData.get("expectedUpdatedAt") ?? "").trim() || undefined;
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

/**
 * Runs an authorized shipment change for a server action: a refusal becomes a
 * form result with its field errors; any other error still throws.
 */
export async function runShipmentChange(change: () => Promise<ShipmentChangeOutcome>): Promise<ActionResult> {
  try {
    await change();
    return actionOk();
  } catch (error) {
    if (!(error instanceof ShipmentUpdateError)) throw error;
    const fieldErrors = error.fields.length > 0
      ? Object.fromEntries(error.fields.map((field) => [field, [error.fieldMessage]]))
      : undefined;
    return actionError(error.message, fieldErrors);
  }
}

const SHIPMENT_TARGET = "commerce_shipment";

export const STALE_SHIPMENT_MESSAGE =
  "This shipment changed since you opened it. Refresh the page to see the saved values, then try again.";

/** Refuses a save or clear made from a render older than the locked row. */
function assertShipmentUnchanged(
  shipment: { updatedAt: Date } | undefined,
  expected: string | undefined,
) {
  const saved = shipment ? shipment.updatedAt.toISOString() : undefined;
  const seen = expected === undefined ? undefined : new Date(expected).toISOString();
  if (saved !== seen) {
    throw new ShipmentUpdateError(STALE_SHIPMENT_MESSAGE, ["status"], "Changed since you opened it; refresh.");
  }
}

/** Payment states that allow a shipment to enter each status. */
const paymentStatesForShipment = {
  booked: ["paid"],
  shipped: ["paid"],
  // A partial refund (one item, a goodwill credit) must not strand an order
  // that is already with the courier.
  delivered: ["paid", "partially_refunded"],
  rto: ["paid", "partially_refunded"],
} as const;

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
      updatedAt: shipments.updatedAt,
    }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
    assertShipmentUnchanged(shipment, input.expectedUpdatedAt);

    const fromStatus: ShipmentStatus | null = shipment?.status ?? null;
    if (!canStaffSetShipmentStatus(fromStatus, input.status)) {
      throw new ShipmentUpdateError(
        fromStatus
          ? `Shipment cannot move from ${fromStatus} to ${input.status}.`
          : `A new shipment cannot start as ${input.status}.`,
        ["status"],
      );
    }

    const tracking = mergeShipmentTracking(shipment ?? null, input);
    const missing = missingTrackingFields(input.status, tracking);
    if (missing.length > 0) {
      throw new ShipmentUpdateError(TRACKING_REQUIRED_MESSAGE, missing, "Required once shipped, delivered or returned.");
    }

    const statusChanged = fromStatus !== input.status;
    // Payment and order-status rules guard a status change only: correcting the
    // courier or AWB of a shipment already in a status stays possible.
    if (statusChanged && hasKey(orderTransitionSources, input.status)) {
      const allowedPaymentStates: readonly string[] = paymentStatesForShipment[input.status];
      if (!allowedPaymentStates.includes(order.paymentState)) {
        throw new ShipmentUpdateError(
          input.status === "booked" || input.status === "shipped"
            ? "Only a paid order can enter fulfilment."
            : `Payment state ${order.paymentState} does not permit a ${input.status} shipment.`,
          ["status"],
        );
      }
      const allowedSources: readonly string[] = orderTransitionSources[input.status];
      if (!allowedSources.includes(order.status)) {
        throw new ShipmentUpdateError(
          `Order status ${order.status} does not permit a ${input.status} shipment.`,
          ["status"],
        );
      }
    }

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
    if (transition && statusChanged && order.status !== transition.status) {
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
      updatedAt: shipments.updatedAt,
    }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
    if (!shipment) throw new ShipmentUpdateError("This order has no shipment yet.");
    assertShipmentUnchanged(shipment, input.expectedUpdatedAt);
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
