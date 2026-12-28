/**
 * Booking a packed parcel with Shiprocket, and following it. Callers authorize
 * first: the server actions in `commerce.ts` require
 * `commerce.shipments.update`; the courier webhook checks its token. Not a
 * "use server" file, so nothing here is reachable from a browser directly.
 *
 * Shiprocket is never called inside a database transaction. Each step is saved
 * as a shipment event before the next one starts, so a lost answer or a crash
 * is resumed with the same reference and no parcel is booked twice.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  and,
  asc,
  commerceOrderItems,
  commerceOrders,
  db,
  eq,
  gt,
  inArray,
  indianStateNames,
  opsAuditEvents,
  shipmentEvents,
  shipments,
  shippingServiceability,
  sql,
} from "@perfume-aura/db";
import { z } from "zod";
import { businessDate } from "./business-date";
import { readShippingAddressSnapshot, type ShipmentStatus } from "./commerce-fulfilment";
import { DO_NOT_SEND_MESSAGE, isOrderRefundCovered } from "./commerce-refund-cover";
import { CommerceRefusal } from "./commerce-refusal";
import {
  applyShipmentChange,
  assertShipmentUnchanged,
  nextShipmentUpdateTime,
  SHIPMENT_TARGET,
  type ShipmentTransaction,
} from "./commerce-shipments";
import { safeAuditMetadata } from "./ops-audit";
import {
  assignAwb,
  cancelShiprocketOrder,
  createLabel,
  createShiprocketOrder,
  findRoadCouriers,
  findShiprocketOrder,
  isShiprocketConfigured,
  readPickupLocation,
  readShiprocketOrder,
  requestPickup,
  SHIPROCKET_UNAVAILABLE_MESSAGE,
  ShiprocketError,
  shiprocketTrackingUrl,
  statusFromCarrier,
  stepsToCarrierStatus,
  trackAwb,
  type AssignedAwb,
  type CarrierUpdate,
  type Parcel,
  type RoadCourier,
} from "./shiprocket";
import { readBookingState, type ShiprocketBooking, type ShiprocketStep } from "./shiprocket-booking-state";

/** Longer than one booking can take, so a crashed run frees itself. */
const RUN_LEASE_MS = 3 * 60 * 1000;
/** Saved for staff; the courier's own wording may name people or places. */
const CARRIER_FAILURE_REASON = "The courier could not deliver this parcel.";

const measure = (label: string, minimum: number, maximum: number) =>
  z.coerce.number({ error: `Enter the ${label}.` })
    .min(minimum, `Use at least ${minimum}.`)
    .max(maximum, `Use at most ${maximum}.`);

const parcelFields = {
  orderId: z.string().uuid(),
  weightGrams: measure("weight in grams", 50, 20_000).int("Use whole grams."),
  lengthCm: measure("length in cm", 1, 100),
  breadthCm: measure("width in cm", 1, 100),
  heightCm: measure("height in cm", 1, 100),
};

export const courierSearchSchema = z.object(parcelFields);
export const shipmentBookingSchema = z.object({
  ...parcelFields,
  courierId: z.string().regex(/^\d{1,20}$/, "Choose a courier."),
  expectedUpdatedAt: z.string().datetime(),
});
export const bookedParcelSchema = z.object({ orderId: z.string().uuid() });
export const bookingCancelSchema = z.object({
  orderId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime(),
});

export type CourierSearchInput = z.infer<typeof courierSearchSchema>;
export type ShipmentBookingInput = z.infer<typeof shipmentBookingSchema>;

export function readBookingForm(formData: FormData) {
  return Object.fromEntries(
    ["orderId", "weightGrams", "lengthCm", "breadthCm", "heightCm", "courierId", "expectedUpdatedAt"]
      .map((name) => [name, String(formData.get(name) ?? "").trim() || undefined]),
  );
}

type Reader = typeof db | ShipmentTransaction;

function requireShiprocket() {
  if (!isShiprocketConfigured()) throw new CommerceRefusal(SHIPROCKET_UNAVAILABLE_MESSAGE);
}

async function readShipment(reader: Reader, orderId: string, isLocked: boolean) {
  const query = reader.select({
    id: shipments.id,
    orderId: shipments.orderId,
    status: shipments.status,
    courier: shipments.courier,
    trackingNumber: shipments.trackingNumber,
    updatedAt: shipments.updatedAt,
  }).from(shipments).where(eq(shipments.orderId, orderId)).limit(1);
  const [shipment] = isLocked ? await query.for("update") : await query;
  return shipment;
}

/** Locks in the same order as every other shipment write: order, then shipment. */
async function lockShipment(transaction: ShipmentTransaction, orderId: string) {
  await transaction.select({ id: commerceOrders.id }).from(commerceOrders).where(eq(commerceOrders.id, orderId)).for("update");
  const shipment = await readShipment(transaction, orderId, true);
  if (!shipment) throw new CommerceRefusal("This order has no shipment yet. Mark it packed first.");
  return shipment;
}

/** The order as Shiprocket needs it, or the reason it cannot be booked. */
async function readBookableOrder(reader: Reader, orderId: string) {
  const [order] = await reader.select({
    id: commerceOrders.id,
    orderNumber: commerceOrders.orderNumber,
    status: commerceOrders.status,
    paymentState: commerceOrders.paymentState,
    email: commerceOrders.guestEmail,
    placedAt: commerceOrders.placedAt,
    valueMinor: sql<number>`(${commerceOrders.subtotalAmountMinor} - ${commerceOrders.discountAmountMinor})::int`,
    address: commerceOrders.shippingAddressSnapshot,
  }).from(commerceOrders).where(eq(commerceOrders.id, orderId)).limit(1);
  if (!order) throw new CommerceRefusal("Order was not found.");
  if (order.status !== "confirmed" && order.status !== "processing") {
    throw new CommerceRefusal("Only a paid order that has not shipped can be booked.");
  }
  if (await isOrderRefundCovered(reader, order.id)) throw new CommerceRefusal(DO_NOT_SEND_MESSAGE);
  if (order.paymentState !== "paid" && order.paymentState !== "partially_refunded") {
    throw new CommerceRefusal("Only a paid order can be booked.");
  }
  const address = readShippingAddressSnapshot(order.address);
  const phone = (address.phone ?? "").replace(/\D/g, "").slice(-10);
  const { recipientName, addressLine1, city, postalCode: pin } = address;
  if (!recipientName || !addressLine1 || !city || !pin || !order.email || !/^[6-9]\d{9}$/.test(phone)) {
    throw new CommerceRefusal("The order's name, address, phone or email is incomplete, so Shiprocket cannot take it. Book it in the Shiprocket panel.");
  }
  const [area] = await reader.select({
    courier: shippingServiceability.courier,
    stateCode: shippingServiceability.stateCode,
  }).from(shippingServiceability).where(eq(shippingServiceability.postalCode, pin)).limit(1);
  if (area?.courier !== "shiprocket" || !area.stateCode) {
    throw new CommerceRefusal(`PIN ${pin} is not set to Shiprocket. Check it in Delivery areas, or use our own rider.`);
  }
  return {
    ...order,
    customer: {
      name: recipientName,
      email: order.email,
      phone,
      address: addressLine1,
      addressLine2: [address.addressLine2, address.landmark ? `Landmark: ${address.landmark}` : null].filter(Boolean).join(", "),
      city: city.slice(0, 30),
      state: indianStateNames[area.stateCode],
      pin,
    },
  };
}

function assertPacked(status: ShipmentStatus | undefined) {
  if (status !== "packed") throw new CommerceRefusal("Mark the parcel packed first, then weigh it and book it.");
}

/** Road couriers and prices for one packed parcel. Changes nothing. */
export async function listRoadCouriers(input: CourierSearchInput): Promise<RoadCourier[]> {
  requireShiprocket();
  const order = await readBookableOrder(db, input.orderId);
  assertPacked((await readShipment(db, input.orderId, false))?.status);
  const pickup = await readPickupLocation();
  const couriers = await findRoadCouriers({
    pickupPin: pickup.pin,
    deliveryPin: order.customer.pin,
    parcel: input,
    declaredValueMinor: order.valueMinor,
  });
  if (couriers.length === 0) {
    throw new CommerceRefusal(`No road courier takes this parcel to PIN ${order.customer.pin}. Use our own rider, or try again later.`);
  }
  return couriers;
}

type StepRow = {
  shipment: { id: string; orderId: string; status: ShipmentStatus };
  attempt: number;
  step: ShiprocketStep;
  userId: string;
  metadata?: Record<string, string | number>;
  idempotencyKey?: string;
};

async function insertStep(writer: Reader, { shipment, attempt, step, userId, metadata, idempotencyKey }: StepRow) {
  await writer.insert(shipmentEvents).values({
    shipmentId: shipment.id,
    orderId: shipment.orderId,
    source: "manual",
    actorId: userId,
    fromStatus: shipment.status,
    toStatus: shipment.status,
    occurredAt: new Date(),
    metadata: { ...metadata, shiprocket_attempt: attempt, shiprocket_step: step },
    idempotencyKey: idempotencyKey ?? `shiprocket:${step}:${shipment.id}:${attempt}:${randomUUID()}`,
  });
}

function assertNotRunning(booking: ShiprocketBooking | null) {
  if (booking?.runningSince && Date.now() - booking.runningSince.getTime() < RUN_LEASE_MS) {
    throw new CommerceRefusal("This parcel is being booked or cancelled right now. Wait three minutes, refresh, and try again.");
  }
}

function hasSameParcel(booking: ShiprocketBooking, parcel: Parcel): boolean {
  return booking.weightGrams === parcel.weightGrams && booking.lengthCm === parcel.lengthCm
    && booking.breadthCm === parcel.breadthCm && booking.heightCm === parcel.heightCm;
}

/** Claims the parcel for one run. The key is unique, so two runs cannot both start. */
async function startRun(
  transaction: ShipmentTransaction,
  shipment: StepRow["shipment"],
  booking: Omit<ShiprocketBooking, "orderId" | "shipmentId" | "awb" | "isPickupRequested" | "runningSince">,
  runs: number,
  userId: string,
) {
  await insertStep(transaction, {
    shipment,
    attempt: booking.attempt,
    step: "started",
    userId,
    metadata: {
      shiprocket_reference: booking.reference,
      weight_grams: booking.weightGrams,
      length_cm: booking.lengthCm,
      breadth_cm: booking.breadthCm,
      height_cm: booking.heightCm,
    },
    idempotencyKey: `shiprocket:started:${shipment.id}:${runs + 1}`,
  });
}

/**
 * Books the parcel with the chosen road courier and saves its AWB, link and
 * `booked` status. A courier other than the one staff chose is cancelled at
 * once, so no parcel leaves by air.
 */
export async function bookShipment(input: ShipmentBookingInput, userId: string): Promise<void> {
  // Everything that can be refused without a trace is checked before the claim.
  const couriers = await listRoadCouriers(input);
  const chosen = couriers.find((courier) => courier.id === input.courierId);
  if (!chosen) throw new CommerceRefusal("That courier no longer takes this parcel by road. Search again.", ["courierId"], "Choose again.");
  const pickup = await readPickupLocation();

  const claim = await db.transaction(async (transaction) => {
    const shipment = await lockShipment(transaction, input.orderId);
    assertShipmentUnchanged(shipment, input.expectedUpdatedAt);
    assertPacked(shipment.status);
    const order = await readBookableOrder(transaction, input.orderId);
    const items = await transaction.select({
      name: sql<string>`${commerceOrderItems.productNameSnapshot} || ' ' || ${commerceOrderItems.sizeMlSnapshot} || ' ml'`,
      sku: commerceOrderItems.skuSnapshot,
      units: commerceOrderItems.quantity,
      unitPriceMinor: commerceOrderItems.unitPriceAmountMinor,
    }).from(commerceOrderItems).where(eq(commerceOrderItems.orderId, input.orderId));
    const { active, attempts, runs } = await readBookingState(transaction, shipment.id);
    assertNotRunning(active);
    if (active && !hasSameParcel(active, input)) {
      throw new CommerceRefusal("An unfinished booking has another weight or size. Use Cancel booking, then book again.", ["weightGrams"], "Different from the unfinished booking.");
    }
    const attempt = active?.attempt ?? attempts + 1;
    const reference = active?.reference ?? (attempt === 1 ? order.orderNumber : `${order.orderNumber}-${attempt}`);
    await startRun(transaction, shipment, {
      attempt,
      reference,
      weightGrams: input.weightGrams,
      lengthCm: input.lengthCm,
      breadthCm: input.breadthCm,
      heightCm: input.heightCm,
    }, runs, userId);
    return { shipment, order, items, attempt, reference, previous: active };
  });

  const { shipment, order, attempt } = claim;
  const save = (step: ShiprocketStep, metadata?: Record<string, string | number>) =>
    insertStep(db, { shipment, attempt, step, userId, ...(metadata ? { metadata } : {}) });
  let remote = claim.previous?.orderId && claim.previous.shipmentId
    ? { orderId: claim.previous.orderId, shipmentId: claim.previous.shipmentId }
    : null;
  let isReleased = false;
  try {
    if (!remote) {
      remote = (claim.previous ? await findShiprocketOrder(claim.reference) : null) ?? await createShiprocketOrder({
        reference: claim.reference,
        orderDate: businessDate(order.placedAt),
        pickupLocation: pickup.name,
        customer: order.customer,
        items: claim.items,
        subtotalMinor: order.valueMinor,
        parcel: input,
      });
      await save("created", { shiprocket_order_id: remote.orderId, shiprocket_shipment_id: remote.shipmentId });
    }

    let assigned: AssignedAwb | null = null;
    if (claim.previous) {
      // The last run may have ended after Shiprocket had already acted.
      const known = await readShiprocketOrder(remote.orderId);
      if (known.isCancelled) {
        await save("released");
        isReleased = true;
        throw new CommerceRefusal("The earlier booking was cancelled in Shiprocket. Book again.");
      }
      if (known.awb) {
        const courier = couriers.find((candidate) => candidate.id === known.courierId);
        assigned = { awb: known.awb, courierId: known.courierId ?? "", courierName: courier?.name ?? known.courierName ?? "" };
      }
    }
    const isResumed = assigned !== null;
    assigned ??= await assignAwb(remote.shipmentId, chosen.id);
    const isRoad = isResumed
      ? couriers.some((courier) => courier.id === assigned?.courierId)
      : assigned.courierId === chosen.id;
    if (!isRoad) {
      await cancelShiprocketOrder(remote.orderId);
      await save("released");
      isReleased = true;
      throw new CommerceRefusal("Shiprocket gave a courier you did not choose, so the booking was cancelled. Search and book again.");
    }

    const { awb, courierName } = assigned;
    await db.transaction((transaction) => applyShipmentChange(transaction, {
      orderId: input.orderId,
      status: "booked",
      courier: courierName,
      trackingNumber: awb,
      trackingUrl: shiprocketTrackingUrl(awb),
      expectedUpdatedAt: input.expectedUpdatedAt,
    }, { source: "manual", userId, booking: { shiprocket_attempt: attempt } }));
  } catch (error) {
    // A refused create left nothing at Shiprocket; anything else is resumed.
    const isNothingHeld = remote === null && error instanceof ShiprocketError && error.isDefinite;
    if (!isReleased) await save(isNothingHeld ? "released" : "paused").catch(() => undefined);
    throw error;
  }
}

/** The live booking of a parcel that has its AWB. */
async function readBookedParcel(orderId: string) {
  requireShiprocket();
  const shipment = await readShipment(db, orderId, false);
  const active = shipment ? (await readBookingState(db, shipment.id)).active : null;
  if (!shipment || !active?.shipmentId || !active.awb) throw new CommerceRefusal("This parcel is not booked with Shiprocket.");
  return { shipment, active, awb: active.awb, remoteShipmentId: active.shipmentId };
}

export async function schedulePickup(orderId: string, userId: string): Promise<void> {
  const { shipment, active, remoteShipmentId } = await readBookedParcel(orderId);
  if (shipment.status !== "booked") throw new CommerceRefusal("The courier already has this parcel.");
  if (active.isPickupRequested) throw new CommerceRefusal("The pickup is already requested.");
  if (await isOrderRefundCovered(db, orderId)) {
    throw new CommerceRefusal("Do not send this order. Use Cancel booking, then the order can be cancelled.");
  }
  const scheduledFor = await requestPickup(remoteShipmentId);
  await insertStep(db, {
    shipment,
    attempt: active.attempt,
    step: "pickup",
    userId,
    ...(scheduledFor ? { metadata: { pickup_date: scheduledFor.slice(0, 40) } } : {}),
    idempotencyKey: `shiprocket:pickup:${shipment.id}:${active.attempt}`,
  });
}

export async function getShippingLabel(orderId: string): Promise<string> {
  return createLabel((await readBookedParcel(orderId)).remoteShipmentId);
}

/**
 * Cancels the booking at Shiprocket first, then closes the shipment here. The
 * order stays open: staff mark it packed again to book another courier.
 */
export async function cancelBooking(
  input: Readonly<{ orderId: string; expectedUpdatedAt: string }>,
  userId: string,
): Promise<void> {
  requireShiprocket();
  const claim = await db.transaction(async (transaction) => {
    const shipment = await lockShipment(transaction, input.orderId);
    assertShipmentUnchanged(shipment, input.expectedUpdatedAt);
    const { active, runs } = await readBookingState(transaction, shipment.id);
    if (!active) throw new CommerceRefusal("Shiprocket holds no booking for this parcel.");
    if (shipment.status !== "packed" && shipment.status !== "booked") {
      throw new CommerceRefusal("The courier already has this parcel, so the booking cannot be cancelled here.");
    }
    assertNotRunning(active);
    await startRun(transaction, shipment, active, runs, userId);
    return { shipment, active };
  });

  const { shipment, active } = claim;
  try {
    const remoteOrderId = active.orderId ?? (await findShiprocketOrder(active.reference))?.orderId;
    if (remoteOrderId) await cancelShiprocketOrder(remoteOrderId);
    await db.transaction(async (transaction) => {
      const saved = await lockShipment(transaction, input.orderId);
      const now = nextShipmentUpdateTime(saved);
      const toStatus = saved.status === "booked" ? "cancelled" : saved.status;
      if (saved.status !== "packed" && saved.status !== "booked") {
        throw new CommerceRefusal("The courier reported this parcel while it was being cancelled. Refresh the page.");
      }
      await transaction.update(shipments)
        .set({ status: toStatus, courier: null, trackingNumber: null, trackingUrl: null, updatedAt: now })
        .where(eq(shipments.id, saved.id));
      await transaction.insert(shipmentEvents).values({
        shipmentId: saved.id,
        orderId: input.orderId,
        source: "manual",
        actorId: userId,
        fromStatus: saved.status,
        toStatus,
        courier: saved.courier,
        trackingNumber: saved.trackingNumber,
        occurredAt: now,
        metadata: { shiprocket_attempt: active.attempt, shiprocket_step: "released" },
        idempotencyKey: `shiprocket:released:${saved.id}:${active.attempt}`,
      });
      await transaction.insert(opsAuditEvents).values({
        id: randomUUID(),
        actorUserId: userId,
        action: "commerce.shipment.booking_cancelled",
        targetType: SHIPMENT_TARGET,
        targetId: saved.id,
        metadata: safeAuditMetadata({
          from_status: saved.status,
          to_status: toStatus,
          from_courier: saved.courier,
          from_tracking_number: saved.trackingNumber,
        }),
      });
    });
  } catch (error) {
    await insertStep(db, { shipment, attempt: active.attempt, step: "paused", userId }).catch(() => undefined);
    throw error;
  }
}

type CarrierSource = { source: "webhook" | "poll"; rawPayload: unknown };

/**
 * Saves one courier report. The same report is saved once; a status we cannot
 * act on (lost, damaged, cancelled by the courier) is kept for staff to read
 * and changes nothing.
 */
async function saveCarrierUpdate(
  parcel: Readonly<{ orderId: string; awb: string }>,
  update: CarrierUpdate,
  { source, rawPayload }: CarrierSource,
): Promise<ShipmentStatus[]> {
  const run = (isRecordOnly: boolean) => db.transaction(async (transaction) => {
    const shipment = await lockShipment(transaction, parcel.orderId);
    if (shipment.trackingNumber !== parcel.awb) return [];
    const digest = createHash("sha256").update(`${parcel.awb}|${update.statusId}|${update.occurredAt}`).digest("hex").slice(0, 40);
    const key = `shiprocket:report:${digest}`;
    const [seen] = await transaction.select({ id: shipmentEvents.id }).from(shipmentEvents)
      .where(sql`${shipmentEvents.shipmentId} = ${shipment.id} AND starts_with(${shipmentEvents.idempotencyKey}, ${key})`).limit(1);
    if (seen) return [];
    const steps = isRecordOnly ? [] : stepsToCarrierStatus(shipment.status, statusFromCarrier(update.statusId));
    for (const status of steps) {
      await applyShipmentChange(transaction, {
        orderId: parcel.orderId,
        status,
        ...(status === "delivery_failed" ? { deliveryFailureReason: CARRIER_FAILURE_REASON } : {}),
      }, { source, carrier: update, idempotencyKey: key, rawPayload });
    }
    if (steps.length === 0) {
      await transaction.insert(shipmentEvents).values({
        shipmentId: shipment.id,
        orderId: parcel.orderId,
        source,
        fromStatus: shipment.status,
        toStatus: shipment.status,
        courier: shipment.courier,
        trackingNumber: shipment.trackingNumber,
        carrierStatusCode: String(update.statusId),
        carrierStatusText: update.label,
        location: update.location,
        occurredAt: new Date(),
        rawPayload,
        idempotencyKey: `${key}:noted`,
      });
    }
    return steps;
  });
  try {
    return await run(false);
  } catch (error) {
    // For example a cancelled order the courier still moved: a person decides.
    if (!(error instanceof CommerceRefusal)) throw error;
    return run(true);
  }
}

/** Staff asked for the latest courier status. */
export async function refreshTracking(orderId: string): Promise<void> {
  const { awb } = await readBookedParcel(orderId);
  const update = await trackAwb(awb);
  if (!update) throw new CommerceRefusal("The courier has reported nothing yet. Try again later.");
  await saveCarrierUpdate({ orderId, awb }, update, { source: "poll", rawPayload: null });
}

/** Parcels asked about in one sweep, and the shortest time between sweeps. */
const QUIET_PARCEL_BATCH = 10;
const QUIET_PARCEL_SWEEP_MS = 30 * 60 * 1000;
let nextSweepAt = 0;
let sweptUpTo: string | null = null;

/**
 * Asks Shiprocket about parcels still on their way, a few at a time, so a
 * parcel does not stay "Shipped" when its webhook never arrived. Open Ops tabs
 * trigger it. The position is kept in memory: a restart only starts over.
 */
export async function refreshParcelsOnTheWay(now = Date.now()): Promise<void> {
  if (!isShiprocketConfigured() || now < nextSweepAt) return;
  nextSweepAt = now + QUIET_PARCEL_SWEEP_MS;
  const parcels = await db.select({ id: shipments.id, orderId: shipments.orderId }).from(shipments)
    .where(and(
      inArray(shipments.status, ["booked", "shipped", "out_for_delivery", "delivery_failed"]),
      sql`EXISTS (SELECT 1 FROM ${shipmentEvents} WHERE ${shipmentEvents.shipmentId} = ${shipments.id} AND ${shipmentEvents.metadata} ? 'shiprocket_attempt')`,
      sweptUpTo ? gt(shipments.id, sweptUpTo) : undefined,
    ))
    .orderBy(asc(shipments.id))
    .limit(QUIET_PARCEL_BATCH);
  sweptUpTo = parcels.length === QUIET_PARCEL_BATCH ? parcels.at(-1)?.id ?? null : null;
  let failed = 0;
  for (const { orderId } of parcels) {
    try {
      await refreshTracking(orderId);
    } catch (error) {
      // Nothing reported yet, or booked by hand since: not a fault.
      if (!(error instanceof CommerceRefusal)) failed += 1;
    }
  }
  if (failed > 0) console.error("[Parcel tracking] some parcels could not be checked", { failed });
}

const webhookSchema = z.object({ awb: z.union([z.string(), z.number()]).transform(String).pipe(z.string().trim().min(1).max(100)) });

/**
 * A webhook only says "look at this AWB". The status saved is the one read back
 * from Shiprocket, so a forged or late message cannot move a parcel. Unknown
 * AWBs, such as Shiprocket's own test message, are ignored.
 */
export async function receiveParcelUpdate(payload: unknown): Promise<void> {
  const parsed = webhookSchema.safeParse(payload);
  if (!parsed.success) return;
  const { awb } = parsed.data;
  const [shipment] = await db.select({ id: shipments.id, orderId: shipments.orderId }).from(shipments)
    .where(eq(shipments.trackingNumber, awb)).limit(1);
  if (!shipment || (await readBookingState(db, shipment.id)).active?.awb !== awb) return;
  const update = await trackAwb(awb);
  if (update) await saveCarrierUpdate({ orderId: shipment.orderId, awb }, update, { source: "webhook", rawPayload: payload });
}
