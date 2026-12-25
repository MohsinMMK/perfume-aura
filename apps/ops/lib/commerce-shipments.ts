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
  countOrderResends,
  db,
  eq,
  notificationOutbox,
  opsAuditEvents,
  orderRoundSuffix,
  shipmentEvents,
  shipments,
  sql,
} from "@perfume-aura/db";
import { z } from "zod";
import {
  canClearShipmentTracking,
  canStaffSetShipmentStatus,
  DELIVERY_FAILURE_REASON_MAX_LENGTH,
  mergeShipmentTracking,
  mergeTrackingUrl,
  missingTrackingFields,
  parseTrackingUrl,
  SHIPMENT_STATUSES,
  SHIPMENT_TEXT_MAX_LENGTH,
  TRACKING_REQUIRED_MESSAGE,
  TRACKING_URL_MAX_LENGTH,
  type ShipmentStatus,
} from "./commerce-fulfilment";
import { DO_NOT_SEND_MESSAGE, isOrderRefundCovered } from "./commerce-refund-cover";
import { CommerceRefusal } from "./commerce-refusal";
import { assertNoShiprocketBooking } from "./shiprocket-booking-state";
import { safeAuditMetadata } from "./ops-audit";

// `shipment_events` caps courier and AWB at 100 characters.
const optionalText = z.string().trim().max(SHIPMENT_TEXT_MAX_LENGTH).optional();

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
  /** Checked again by `parseTrackingUrl` in the write path. */
  trackingUrl: z.string().trim().max(TRACKING_URL_MAX_LENGTH).optional(),
  /** Required when the shipment moves to `delivery_failed`. */
  deliveryFailureReason: z.string().trim().max(DELIVERY_FAILURE_REASON_MAX_LENGTH).optional(),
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
    trackingUrl: String(formData.get("trackingUrl") ?? "").trim() || undefined,
    deliveryFailureReason: String(formData.get("deliveryFailureReason") ?? "").trim() || undefined,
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

type ShipmentField = "courier" | "trackingNumber" | "trackingUrl" | "deliveryFailureReason" | "status";

/** A shipment refusal staff can act on, naming the form fields it concerns. */
export class ShipmentUpdateError extends CommerceRefusal {
  constructor(message: string, fields: readonly ShipmentField[] = [], fieldMessage: string = message) {
    super(message, fields, fieldMessage);
    this.name = "ShipmentUpdateError";
  }
}

export type ShipmentChangeOutcome = { changed: boolean };

export const SHIPMENT_TARGET = "commerce_shipment";

export const STALE_SHIPMENT_MESSAGE =
  "This shipment changed since you opened it. Refresh the page to see the saved values, then try again.";

/** Refuses a save or clear made from a render older than the locked row. */
export function assertShipmentUnchanged(
  shipment: { updatedAt: Date } | undefined,
  expected: string | undefined,
) {
  const saved = shipment ? shipment.updatedAt.toISOString() : undefined;
  const seen = expected === undefined ? undefined : new Date(expected).toISOString();
  if (saved !== seen) {
    throw new ShipmentUpdateError(STALE_SHIPMENT_MESSAGE, ["status"], "Changed since you opened it; refresh.");
  }
}

/**
 * The time to save a locked shipment with. `updated_at` is also the version
 * `assertShipmentUnchanged` compares, in milliseconds, so it always moves
 * forward, even for two saves in one millisecond or a clock set back.
 */
export function nextShipmentUpdateTime(shipment: { updatedAt: Date } | undefined): Date {
  return new Date(Math.max(Date.now(), shipment ? shipment.updatedAt.getTime() + 1 : 0));
}

/**
 * A parcel already with the courier still arrives or comes back, refunded or
 * not. Whether one may still leave is `isOrderRefundCovered`.
 */
const PAID_STATES: readonly string[] = ["paid", "partially_refunded", "refunded"];

/** The steps by which staff send a parcel out. */
const SENDING_STATUSES: readonly ShipmentStatus[] = ["packed", "booked", "shipped"];

const orderTransitionSources = {
  packed: ["confirmed", "processing"],
  booked: ["confirmed", "processing"],
  shipped: ["confirmed", "processing", "shipped"],
  // Delivery attempts happen while the order is shipped; the `0017` trigger
  // has no order move for them, so the order status stays.
  out_for_delivery: ["shipped"],
  delivery_failed: ["shipped"],
  delivered: ["shipped", "delivered"],
  rto: ["shipped", "delivered", "returned"],
} as const;

/**
 * The order event each shipment step writes. `status` is the order status it
 * moves to, or null when the order stays where it is. Only moves the `0017`
 * trigger admits for Ops are listed.
 */
const orderTransition = {
  packed: { status: "processing", eventType: "packed" },
  booked: { status: "processing", eventType: "shipment_booked" },
  shipped: { status: "shipped", eventType: "shipped" },
  out_for_delivery: { status: null, eventType: "out_for_delivery" },
  delivery_failed: { status: null, eventType: "delivery_failed" },
  delivered: { status: "delivered", eventType: "delivered" },
  rto: { status: "returned", eventType: "returned" },
} as const;

/** The email each step queues. The storefront's drain must know the kind first. */
const shipmentMailKinds = {
  shipped: "order_shipped",
  out_for_delivery: "order_out_for_delivery",
  delivery_failed: "order_delivery_failed",
  delivered: "order_delivered",
  rto: "order_returning",
} as const;

function hasKey<T extends object>(record: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(record, key);
}

/** Host of a tracking link for the audit trail, which never stores URLs. */
function linkHost(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Saves a shipment status, courier, AWB and tracking link. A blank courier,
 * AWB or link keeps the saved value; once shipped, courier and AWB are
 * required (own rider needs only the courier); `delivery_failed` needs a
 * reason. In one transaction, with the order row locked first, every change
 * writes a `shipment_events` row and an `ops_audit_events` row, and every
 * fulfilment step writes its order event.
 */
export async function applyShipmentUpdate(
  input: ShipmentUpdateInput,
  actorUserId: string,
): Promise<ShipmentChangeOutcome> {
  return db.transaction((transaction) => applyShipmentChange(transaction, input, { source: "manual", userId: actorUserId }));
}

export type ShipmentTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Who is saving: a signed-in member of staff, or Shiprocket's own report. */
export type ShipmentActor =
  | {
    source: "manual";
    userId: string;
    /** Set only by the Shiprocket booking code, which owns the AWB it saves. */
    booking?: Record<string, string | number>;
  }
  | {
    source: "webhook" | "poll";
    carrier: { statusId: number; label: string; location: string | null };
    idempotencyKey: string;
    rawPayload: unknown;
  };

/**
 * The shipment save inside the caller's transaction. A staff save is refused
 * when the page is stale or when Shiprocket holds a live booking that the save
 * would contradict; a courier report has no page, so only the rules on status
 * and payment apply to it.
 */
export async function applyShipmentChange(
  transaction: ShipmentTransaction,
  input: ShipmentUpdateInput,
  actor: ShipmentActor,
): Promise<ShipmentChangeOutcome> {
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
    trackingUrl: shipments.trackingUrl,
    deliveryFailureReason: shipments.deliveryFailureReason,
    updatedAt: shipments.updatedAt,
  }).from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
  if (actor.source === "manual") assertShipmentUnchanged(shipment, input.expectedUpdatedAt);
  const actorUserId = actor.source === "manual" ? actor.userId : null;

  const fromStatus: ShipmentStatus | null = shipment?.status ?? null;
  if (!canStaffSetShipmentStatus(fromStatus, input.status)) {
    throw new ShipmentUpdateError(
      fromStatus
        ? `Shipment cannot move from ${fromStatus} to ${input.status}.`
        : `A new shipment cannot start as ${input.status}.`,
      ["status"],
    );
  }

  let submittedUrl: string | undefined;
  if (input.trackingUrl) {
    const checked = parseTrackingUrl(input.trackingUrl);
    if (!checked.ok) throw new ShipmentUpdateError(checked.message, ["trackingUrl"]);
    submittedUrl = checked.url;
  }

  const tracking = mergeShipmentTracking(shipment ?? null, input);
  const missing = missingTrackingFields(input.status, tracking);
  if (missing.length > 0) {
    throw new ShipmentUpdateError(TRACKING_REQUIRED_MESSAGE, missing, "Required once the parcel has shipped.");
  }
  const trackingUrl = mergeTrackingUrl(shipment ?? null, submittedUrl, tracking);

  const statusChanged = fromStatus !== input.status;
  if (statusChanged && order.status === "cancelled") {
    throw new ShipmentUpdateError("This order is cancelled; its shipment cannot change.", ["status"], "Order cancelled.");
  }
  const failureReason = input.status === "delivery_failed" ? input.deliveryFailureReason || null : null;
  if (statusChanged && input.status === "delivery_failed" && !failureReason) {
    throw new ShipmentUpdateError(
      "Say why the delivery failed.",
      ["deliveryFailureReason"],
      "Required for a failed delivery.",
    );
  }

  // Payment and order-status rules guard a status change only: correcting the
  // courier or AWB of a shipment already in a status stays possible.
  if (statusChanged && hasKey(orderTransitionSources, input.status)) {
    const isSending = SENDING_STATUSES.includes(input.status);
    if (!PAID_STATES.includes(order.paymentState)) {
      throw new ShipmentUpdateError(
        isSending
          ? "Only a paid order can enter fulfilment."
          : `Payment state ${order.paymentState} does not permit a ${input.status} shipment.`,
        ["status"],
      );
    }
    // Staff may not send a refunded order. A courier's report, and the AWB of a
    // booking Shiprocket has already made, are facts and are always saved.
    const isStaffChoice = actor.source === "manual" && !actor.booking;
    if (isSending && isStaffChoice && await isOrderRefundCovered(transaction, order.id)) {
      throw new ShipmentUpdateError(DO_NOT_SEND_MESSAGE, ["status"], "Do not send this order.");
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
  const trackingUrlChanged = (shipment?.trackingUrl ?? null) !== trackingUrl;
  const reasonChanged = failureReason !== null && (shipment?.deliveryFailureReason ?? null) !== failureReason;
  const trackingChanged = courierChanged || trackingNumberChanged || trackingUrlChanged;
  if (shipment && actor.source === "manual" && !actor.booking) {
    const isBeforeBooked = shipment.status === "pending" || shipment.status === "packed";
    if (input.status === "cancelled" || trackingChanged || (isBeforeBooked && statusChanged)) {
      await assertNoShiprocketBooking(transaction, shipment.id);
    }
  }
  const shipmentChanged = !shipment || statusChanged || trackingChanged || reasonChanged;
  if (!shipmentChanged) return { changed: false };
  const now = nextShipmentUpdateTime(shipment);
  const entered = (status: ShipmentStatus) => statusChanged && input.status === status;

  const values = {
    status: input.status,
    courier: tracking.courier,
    trackingNumber: tracking.trackingNumber,
    trackingUrl,
    // Milestone times record the transition, not a later correction.
    packedAt: entered("packed") ? now : undefined,
    shippedAt: entered("shipped") ? now : undefined,
    outForDeliveryAt: entered("out_for_delivery") ? now : undefined,
    // A corrected reason on a row without a failure time still satisfies
    // `shipments_delivery_failure_check`.
    lastDeliveryFailureAt: entered("delivery_failed")
      ? now
      : failureReason
        ? sql`coalesce(${shipments.lastDeliveryFailureAt}, ${now})`
        : undefined,
    deliveryFailureReason: failureReason ?? undefined,
    deliveredAt: entered("delivered") ? now : undefined,
    rtoAt: entered("rto") ? now : undefined,
    updatedAt: now,
  };
  let shipmentId: string;
  if (shipment) {
    await transaction.update(shipments).set(values).where(eq(shipments.id, shipment.id));
    shipmentId = shipment.id;
  } else {
    const [created] = await transaction.insert(shipments)
      .values({ orderId: order.id, ...values })
      .returning({ id: shipments.id });
    if (!created) throw new Error("Shipment could not be created");
    shipmentId = created.id;
  }

  const shipmentEventId = randomUUID();
  await transaction.insert(shipmentEvents).values({
    id: shipmentEventId,
    shipmentId,
    orderId: order.id,
    source: actor.source,
    actorId: actorUserId,
    fromStatus,
    toStatus: input.status,
    courier: tracking.courier,
    trackingNumber: tracking.trackingNumber,
    occurredAt: now,
    metadata: {
      tracking_link: trackingUrl,
      ...(failureReason ? { delivery_failure_reason: failureReason } : {}),
      ...(actor.source === "manual" ? actor.booking : {}),
    },
    ...(actor.source === "manual"
      ? { idempotencyKey: `ops:${shipmentId}:${shipmentEventId}` }
      : {
        carrierStatusCode: String(actor.carrier.statusId),
        carrierStatusText: actor.carrier.label,
        location: actor.carrier.location,
        rawPayload: actor.rawPayload,
        idempotencyKey: `${actor.idempotencyKey}:${input.status}`,
      }),
  });

  if (statusChanged || !shipment) {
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
        ...(failureReason && statusChanged ? { delivery_failure_reason: failureReason } : {}),
      }),
    });
  }
  if (trackingChanged) {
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
        // The audit trail never stores URLs; the host is enough to review.
        tracking_link_changed: trackingUrlChanged,
        to_tracking_link_host: linkHost(trackingUrl),
      }),
    });
  }

  const transition = hasKey(orderTransition, input.status) ? orderTransition[input.status] : null;
  if (transition && statusChanged) {
    const toOrderStatus = transition.status ?? order.status;
    const orderMoves = toOrderStatus !== order.status;
    if (orderMoves) {
      await transaction.update(commerceOrders).set({ status: toOrderStatus, updatedAt: now }).where(eq(commerceOrders.id, order.id));
    }
    const round = orderMoves ? orderRoundSuffix(await countOrderResends(transaction, order.id)) : "";
    const [orderEvent] = await transaction.insert(commerceOrderEvents).values({
      orderId: order.id,
      eventType: transition.eventType,
      fromStatus: order.status,
      toStatus: toOrderStatus,
      // A move happens once per trip, so its key stays stable and the
      // shipped and delivered emails are queued once for each trip. Steps that leave the
      // order where it is (another attempt, a re-booking) are each recorded.
      idempotencyKey: orderMoves
        ? `shipment:${order.id}:${input.status}${round}`
        : `shipment:${order.id}:${input.status}:${shipmentEventId}`,
      actorId: actorUserId,
    }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
    // Email seam: the storefront outbox drain sends these once SMTP is
    // configured (`CUSTOMER_SMTP_*`); until then they wait and nothing is sent.
    const isAttempt = input.status === "out_for_delivery" || input.status === "delivery_failed";
    if (orderEvent && (orderMoves || isAttempt) && hasKey(shipmentMailKinds, input.status)) {
      await transaction.insert(notificationOutbox).values({
        orderEventId: orderEvent.id,
        kind: shipmentMailKinds[input.status],
      }).onConflictDoNothing();
    }
  }
  if (entered("delivered")) {
    await transaction
      .update(commerceOrderItems)
      .set({ fulfilledQuantity: sql`${commerceOrderItems.quantity}` })
      .where(eq(commerceOrderItems.orderId, order.id));
  }
  return { changed: true };
}

/**
 * Deliberately removes courier, AWB and tracking link, only before the parcel
 * has shipped. The removed values are kept in the shipment event and audit row.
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
      trackingUrl: shipments.trackingUrl,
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
    if (!shipment.courier && !shipment.trackingNumber && !shipment.trackingUrl) {
      throw new ShipmentUpdateError("No courier or tracking number is saved.");
    }
    await assertNoShiprocketBooking(transaction, shipment.id);

    const now = nextShipmentUpdateTime(shipment);
    await transaction.update(shipments).set({
      courier: null,
      trackingNumber: null,
      trackingUrl: null,
      updatedAt: now,
    }).where(eq(shipments.id, shipment.id));
    const shipmentEventId = randomUUID();
    await transaction.insert(shipmentEvents).values({
      id: shipmentEventId,
      shipmentId: shipment.id,
      orderId: order.id,
      source: "manual",
      actorId: actorUserId,
      fromStatus: shipment.status,
      toStatus: shipment.status,
      courier: null,
      trackingNumber: null,
      occurredAt: now,
      metadata: {
        tracking_cleared: true,
        cleared_courier: shipment.courier,
        cleared_tracking_number: shipment.trackingNumber,
      },
      idempotencyKey: `ops:${shipment.id}:${shipmentEventId}`,
    });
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
        tracking_link_cleared: shipment.trackingUrl !== null,
      }),
    });
    return { changed: true };
  });
}
