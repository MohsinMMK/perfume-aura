/**
 * What Shiprocket holds for a parcel, rebuilt from the append-only
 * `shipment_events` trail. No booking column exists: each step of a booking
 * leaves an event, so a lost reply is resumed instead of booked twice.
 */
import { and, asc, eq, shipmentEvents, sql, type db } from "@perfume-aura/db";
import { CommerceRefusal } from "./commerce-refusal";

/** Bookkeeping events; they carry `shiprocket_step` and are hidden from history. */
export type ShiprocketStep = "started" | "created" | "paused" | "released" | "pickup";

type Reader = Pick<typeof db, "select">;

export type ShiprocketBooking = {
  attempt: number;
  /** Our order number at Shiprocket: a cancelled one can never be reused. */
  reference: string;
  weightGrams: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  orderId: string | null;
  shipmentId: string | null;
  awb: string | null;
  isPickupRequested: boolean;
  /** When a run started and has not yet finished; null when none is running. */
  runningSince: Date | null;
};

export type BookingState = {
  /** The booking Shiprocket may still hold, or null. */
  active: ShiprocketBooking | null;
  attempts: number;
  /** Counts every run, so each start has its own key. */
  runs: number;
};

type EventRow = { metadata: Record<string, string | number | boolean | null>; recordedAt: Date; trackingNumber: string | null };

export function foldBookingEvents(events: readonly EventRow[]): BookingState {
  let active = null as ShiprocketBooking | null;
  let attempts = 0;
  let runs = 0;
  for (const { metadata, recordedAt, trackingNumber } of events) {
    const attempt = Number(metadata.shiprocket_attempt);
    const step = metadata.shiprocket_step as ShiprocketStep | undefined;
    if (step === "started") {
      runs += 1;
      attempts = Math.max(attempts, attempt);
      active = active?.attempt === attempt ? { ...active, runningSince: recordedAt } : {
        attempt,
        reference: String(metadata.shiprocket_reference),
        weightGrams: Number(metadata.weight_grams),
        lengthCm: Number(metadata.length_cm),
        breadthCm: Number(metadata.breadth_cm),
        heightCm: Number(metadata.height_cm),
        orderId: null,
        shipmentId: null,
        awb: null,
        isPickupRequested: false,
        runningSince: recordedAt,
      };
    } else if (active?.attempt === attempt) {
      if (step === "released") active = null;
      else if (step === "paused") active = { ...active, runningSince: null };
      else if (step === "pickup") active = { ...active, isPickupRequested: true };
      else if (step === "created") {
        active = { ...active, orderId: String(metadata.shiprocket_order_id), shipmentId: String(metadata.shiprocket_shipment_id) };
      } else active = { ...active, awb: trackingNumber, runningSince: null };
    }
  }
  return { active, attempts, runs };
}

export async function readBookingState(reader: Reader, shipmentId: string): Promise<BookingState> {
  const events = await reader.select({
    metadata: shipmentEvents.metadata,
    recordedAt: shipmentEvents.recordedAt,
    trackingNumber: shipmentEvents.trackingNumber,
  }).from(shipmentEvents)
    .where(and(eq(shipmentEvents.shipmentId, shipmentId), sql`${shipmentEvents.metadata} ? 'shiprocket_attempt'`))
    .orderBy(asc(shipmentEvents.recordedAt), asc(shipmentEvents.occurredAt));
  return foldBookingEvents(events);
}

export async function assertNoShiprocketBooking(reader: Reader, shipmentId: string): Promise<void> {
  if ((await readBookingState(reader, shipmentId)).active) {
    throw new CommerceRefusal("This parcel is booked with Shiprocket. Use Cancel booking first, then try again.");
  }
}
