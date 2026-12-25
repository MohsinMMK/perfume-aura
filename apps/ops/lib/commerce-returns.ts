/**
 * Bottles coming back: customer returns, and parcels the courier returned to
 * origin (RTO). Callers authorize first: the server actions in `commerce.ts`
 * require `commerce.support.manage` for returns and
 * `commerce.shipments.update` for parcels. Not a "use server" file, so nothing
 * here is reachable from a browser directly.
 *
 * Staff say how many bottles are fit to sell; only those go back to stock.
 * Refunds stay a separate owner action.
 */
import {
  and,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceRefunds,
  commerceReturnItems,
  commerceReturns,
  countOrderResends,
  db,
  eq,
  gte,
  notificationOutbox,
  opsAuditEvents,
  orderRoundSuffix,
  paymentAttempts,
  restockOrderItemsInTransaction,
  runDomainTransaction,
  shipments,
  sql,
  type SQL,
} from "@perfume-aura/db";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { PARCEL_RECEIVED_EVENT_TYPE, SELLABLE_FIELD_PREFIX } from "./commerce-fulfilment";
import { canTransitionCommerceReturn } from "./commerce-lifecycle";
import { CommerceRefusal } from "./commerce-refusal";
import { safeAuditMetadata } from "./ops-audit";

const sellableSchema = z.record(
  z.string().uuid(),
  z.string().trim().regex(/^\d{1,4}$/, "Enter a whole number, 0 or more.").transform(Number),
);

function readSellable(formData: FormData): Record<string, string> {
  const sellable: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (name.startsWith(SELLABLE_FIELD_PREFIX) && typeof value === "string") {
      sellable[name.slice(SELLABLE_FIELD_PREFIX.length)] = value;
    }
  }
  return sellable;
}

/** Every item needs a count from 0 to its quantity; nothing is assumed. */
function sellableLines(
  items: readonly { orderItemId: string; quantity: number }[],
  sellable: Readonly<Record<string, number>>,
) {
  if (Object.keys(sellable).some((id) => !items.some((item) => item.orderItemId === id))) {
    throw new CommerceRefusal("A bottle does not belong to this order. Refresh the page and try again.");
  }
  return items.map(({ orderItemId, quantity }) => {
    const count = sellable[orderItemId];
    if (count === undefined || count > quantity) {
      throw new CommerceRefusal(
        "Enter how many bottles of each item are fit to sell, from 0 to the quantity returned.",
        ["sellable"],
      );
    }
    return { orderItemId, quantity: count };
  });
}

const RETURN_STATUSES = ["requested", "approved", "received", "refunded", "rejected", "cancelled"] as const;

export const returnStatusSchema = z.object({
  returnId: z.string().uuid(),
  expectedStatus: z.enum(RETURN_STATUSES),
  status: z.enum(RETURN_STATUSES),
  resolutionNotes: z.string().trim().max(2_000).optional(),
  sellable: sellableSchema,
}).superRefine((value, context) => {
  if (["rejected", "cancelled"].includes(value.status) && !value.resolutionNotes) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["resolutionNotes"], message: "Write the reason the customer will see." });
  }
});

export type ReturnStatusInput = z.infer<typeof returnStatusSchema>;

export function readReturnStatusForm(formData: FormData) {
  return {
    returnId: formData.get("returnId"),
    expectedStatus: formData.get("expectedStatus"),
    status: formData.get("status"),
    resolutionNotes: String(formData.get("resolutionNotes") ?? "").trim() || undefined,
    sellable: readSellable(formData),
  };
}

/**
 * Moves a return one step, order row locked first. Marking it received puts
 * the sellable bottles back in stock in the same transaction, once: a repeat
 * finds the return already moved.
 */
export async function updateReturnStatus(input: ReturnStatusInput, actorUserId: string): Promise<void> {
  const [found] = await db.select({ orderId: commerceReturns.orderId })
    .from(commerceReturns).where(eq(commerceReturns.id, input.returnId)).limit(1);
  if (!found) throw new CommerceRefusal("Return request was not found.");
  await runDomainTransaction(async (tx) => {
    const [order] = await tx.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      status: commerceOrders.status,
      paymentState: commerceOrders.paymentState,
    }).from(commerceOrders).where(eq(commerceOrders.id, found.orderId)).for("update").limit(1);
    const [current] = await tx.select({ status: commerceReturns.status, requestedAt: commerceReturns.requestedAt })
      .from(commerceReturns).where(eq(commerceReturns.id, input.returnId)).for("update").limit(1);
    if (!order || !current) throw new CommerceRefusal("Return request was not found.");
    if (current.status !== input.expectedStatus) {
      throw new CommerceRefusal("This return changed after the page loaded. Refresh the page and try again.", ["status"]);
    }
    if (!canTransitionCommerceReturn(current.status, input.status)) {
      throw new CommerceRefusal(`A return cannot move from ${current.status} to ${input.status}.`, ["status"]);
    }
    if (current.status === input.status) return;
    const readRefundSinceRequest = async (state: SQL) => (await tx
      .select({ id: commerceRefunds.id }).from(commerceRefunds)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, commerceRefunds.paymentAttemptId))
      .where(and(eq(paymentAttempts.orderId, order.id), gte(commerceRefunds.createdAt, current.requestedAt), state))
      .limit(1))[0];
    // The customer must not read "refused" while the money for it is on its way.
    if (current.status === "received" && input.status === "rejected"
      && await readRefundSinceRequest(sql`${commerceRefunds.status} NOT IN ('failed', 'cancelled')`)) {
      throw new CommerceRefusal(
        "A refund was already sent for this return, so it cannot be refused. Mark it refunded once Cashfree confirms the refund.",
        ["status"],
      );
    }
    if (input.status === "refunded" && order.paymentState !== "refunded") {
      // The delivery charge, or items the customer kept, are not refunded, so a
      // partial refund confirmed since the request also settles the return.
      const isConfirmed = order.paymentState === "partially_refunded"
        && await readRefundSinceRequest(eq(commerceRefunds.status, "succeeded"));
      if (!isConfirmed) {
        throw new CommerceRefusal(
          "Mark a return refunded only after Cashfree confirms a refund made for it.",
          ["status"],
        );
      }
    }

    let restockedBottles: number | null = null;
    if (input.status === "received") {
      const items = await tx.select({
        orderItemId: commerceReturnItems.orderItemId,
        quantity: commerceReturnItems.quantity,
      }).from(commerceReturnItems).where(eq(commerceReturnItems.returnId, input.returnId));
      const lines = sellableLines(items, input.sellable);
      await tx.update(commerceReturnItems)
        .set({ receivedQuantity: commerceReturnItems.quantity })
        .where(eq(commerceReturnItems.returnId, input.returnId));
      restockedBottles = await restockOrderItemsInTransaction(tx, {
        orderId: order.id,
        lines,
        idempotencyPrefix: `commerce-return:${input.returnId}`,
        note: `Customer return, order ${order.orderNumber}`,
        actorUserId,
      });
    }

    const isTerminal = ["refunded", "rejected", "cancelled"].includes(input.status);
    await tx.update(commerceReturns).set({
      status: input.status,
      // A step without a new message keeps the last one the customer was sent.
      resolutionNotes: input.resolutionNotes ?? undefined,
      resolvedAt: isTerminal ? new Date() : null,
    }).where(eq(commerceReturns.id, input.returnId));
    // Cashfree's confirmation already emails the customer about the refund.
    if (input.status !== "refunded") {
      const kind = `return_${input.status}`;
      const [event] = await tx.insert(commerceOrderEvents).values({
        orderId: order.id,
        eventType: kind,
        fromStatus: order.status,
        toStatus: order.status,
        idempotencyKey: `return:${input.returnId}:${input.status}`,
        actorId: actorUserId,
      }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
      if (event) await tx.insert(notificationOutbox).values({ orderEventId: event.id, kind });
    }
    await tx.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.return.status_updated",
      targetType: "commerce_return",
      targetId: input.returnId,
      metadata: safeAuditMetadata({
        order_number: order.orderNumber,
        from_status: current.status,
        to_status: input.status,
        resolution_recorded: Boolean(input.resolutionNotes),
        ...(restockedBottles === null ? {} : { restocked_bottles: restockedBottles }),
      }),
    });
  });
}

export const parcelReceivedSchema = z.object({
  orderId: z.string().uuid(),
  sellable: sellableSchema,
});

export type ParcelReceivedInput = z.infer<typeof parcelReceivedSchema>;

export function readParcelReceivedForm(formData: FormData) {
  return { orderId: formData.get("orderId"), sellable: readSellable(formData) };
}

/**
 * Records that a parcel returned to origin is physically back, once per
 * trip, and restocks its sellable bottles. It is recorded even when none are.
 */
export async function receiveReturnedParcel(input: ParcelReceivedInput, actorUserId: string): Promise<void> {
  await runDomainTransaction(async (tx) => {
    const [order] = await tx.select({
      id: commerceOrders.id,
      orderNumber: commerceOrders.orderNumber,
      status: commerceOrders.status,
    }).from(commerceOrders).where(eq(commerceOrders.id, input.orderId)).for("update").limit(1);
    if (!order) throw new CommerceRefusal("Order was not found.");
    const [shipment] = await tx.select({ status: shipments.status })
      .from(shipments).where(eq(shipments.orderId, order.id)).for("update").limit(1);
    if (shipment?.status !== "rto") {
      throw new CommerceRefusal("Mark the parcel as coming back to the shop before you receive it.");
    }
    const round = orderRoundSuffix(await countOrderResends(tx, order.id));
    const [event] = await tx.insert(commerceOrderEvents).values({
      orderId: order.id,
      eventType: PARCEL_RECEIVED_EVENT_TYPE,
      fromStatus: order.status,
      toStatus: order.status,
      idempotencyKey: `parcel-received:${order.id}${round}`,
      actorId: actorUserId,
    }).onConflictDoNothing().returning({ id: commerceOrderEvents.id });
    if (!event) throw new CommerceRefusal("This parcel was already received back.");

    const items = await tx.select({ orderItemId: commerceOrderItems.id, quantity: commerceOrderItems.quantity })
      .from(commerceOrderItems).where(eq(commerceOrderItems.orderId, order.id));
    const restockedBottles = await restockOrderItemsInTransaction(tx, {
      orderId: order.id,
      lines: sellableLines(items, input.sellable),
      idempotencyPrefix: `commerce-rto${round}`,
      note: `Parcel returned to origin, order ${order.orderNumber}`,
      actorUserId,
    });
    await tx.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.order.parcel_received",
      targetType: "commerce_order",
      targetId: order.id,
      metadata: safeAuditMetadata({
        order_number: order.orderNumber,
        restocked_bottles: restockedBottles,
      }),
    });
  });
}
