/**
 * Shiprocket API client, server only. It is off until all four settings are
 * present, and it books road couriers only: perfume contains alcohol, so no
 * parcel may travel by air. Nothing here logs a request, a reply or a customer.
 */
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ShipmentStatus } from "./commerce-fulfilment";
import { CommerceRefusal } from "./commerce-refusal";

const BASE_URL = "https://apiv2.shiprocket.in/v1/external";
const REQUEST_TIMEOUT_MS = 20_000;
/** Shiprocket tokens last 10 days; renew a day early. */
const TOKEN_LIFETIME_MS = 9 * 24 * 60 * 60 * 1000;
const MINIMUM_WEBHOOK_TOKEN_LENGTH = 32;

export const SHIPROCKET_UNAVAILABLE_MESSAGE = "Shiprocket is not connected yet. Book in the Shiprocket panel and enter the courier and tracking number here.";

export type ShiprocketConfig = Readonly<{ email: string; password: string; webhookToken: string }>;

/** All four settings, or null: a half-filled setup stays off. */
export function shiprocketConfig(env: Readonly<Record<string, string | undefined>> = process.env): ShiprocketConfig | null {
  const email = env.SHIPROCKET_API_EMAIL?.trim();
  const password = env.SHIPROCKET_API_PASSWORD;
  const webhookToken = env.SHIPPING_WEBHOOK_TOKEN?.trim();
  if (env.SHIPPING_PROVIDER !== "shiprocket" || !email || !password) return null;
  if (!webhookToken || webhookToken.length < MINIMUM_WEBHOOK_TOKEN_LENGTH) return null;
  return { email, password, webhookToken };
}

export function isShiprocketConfigured(): boolean {
  return shiprocketConfig() !== null;
}

/** Compares the webhook's `x-api-key` in constant time. */
export function isShippingWebhookToken(supplied: string | null, config: ShiprocketConfig): boolean {
  const received = Buffer.from(supplied ?? "");
  const expected = Buffer.from(config.webhookToken);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Shiprocket answered and refused; its own reason is shown to staff only. */
export class ShiprocketError extends CommerceRefusal {
  constructor(message: string, /** False when the outcome is unknown: no reply or a server error. */ readonly isDefinite: boolean) {
    super(message);
    this.name = "ShiprocketError";
  }
}

let cachedToken: { email: string; password: string; value: string; expiresAt: number } | null = null;

/** Tests only: forget the signed-in token. */
export function resetShiprocketToken(): void {
  cachedToken = null;
}

async function login(config: ShiprocketConfig): Promise<string> {
  const { status, body } = await send("POST", "/auth/login", null, { email: config.email, password: config.password });
  const parsed = z.object({ token: z.string().min(1) }).safeParse(body);
  if (status !== 200 || !parsed.success) {
    throw new ShiprocketError("Shiprocket refused our sign-in. Check the API user in Shiprocket settings.", status > 0 && status < 500);
  }
  cachedToken = { email: config.email, password: config.password, value: parsed.data.token, expiresAt: Date.now() + TOKEN_LIFETIME_MS };
  return parsed.data.token;
}

type Method = "GET" | "POST";

async function send(method: Method, path: string, token: string | null, payload?: unknown): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ShiprocketError("Shiprocket did not answer. Try again in three minutes; nothing is booked twice.", false);
  }
  const text = await response.text().catch(() => "");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  return { status: response.status, body };
}

const errorBody = z.object({ message: z.string().optional(), errors: z.record(z.string(), z.array(z.string())).optional() });

function providerReason(body: unknown): string {
  const parsed = errorBody.safeParse(body);
  if (!parsed.success) return "";
  const detail = Object.values(parsed.data.errors ?? {}).flat()[0] ?? parsed.data.message ?? "";
  return detail.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

/**
 * One call with the cached token. An expired token is renewed once: a 401 was
 * never processed, so repeating it is safe. No other failure is repeated.
 */
async function call(method: Method, path: string, payload?: unknown): Promise<unknown> {
  const config = shiprocketConfig();
  if (!config) throw new CommerceRefusal(SHIPROCKET_UNAVAILABLE_MESSAGE);
  const isCached = cachedToken !== null && cachedToken.expiresAt > Date.now()
    && cachedToken.email === config.email && cachedToken.password === config.password;
  let result = await send(method, path, isCached && cachedToken ? cachedToken.value : await login(config), payload);
  if (result.status === 401 && isCached) {
    cachedToken = null;
    result = await send(method, path, await login(config), payload);
  }
  if (result.status < 200 || result.status >= 300) {
    if (result.status === 401) cachedToken = null;
    const reason = providerReason(result.body);
    throw new ShiprocketError(
      result.status >= 500 || !reason ? `Shiprocket could not do this (error ${result.status}).` : `Shiprocket said: ${reason}`,
      result.status < 500,
    );
  }
  return result.body;
}

function read<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ShiprocketError("Shiprocket sent an answer we do not recognise. Check the order in the Shiprocket panel.", false);
  return parsed.data;
}

const id = z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{1,20}$/));
const optionalText = z.union([z.string(), z.number()]).nullish().transform((value) => String(value ?? "").trim() || null);

export type Parcel = Readonly<{ weightGrams: number; lengthCm: number; breadthCm: number; heightCm: number }>;

export type RoadCourier = { id: string; name: string; rateMinor: number; expectedBy: string | null };

const courierSchema = z.object({
  courier_company_id: id,
  courier_name: z.string().trim().min(1).max(100),
  is_surface: z.boolean(),
  blocked: z.union([z.number(), z.boolean()]).nullish(),
  rate: z.coerce.number().nonnegative(),
  etd: z.string().nullish(),
});

/** Road couriers for one prepaid parcel, cheapest first. Air couriers never appear. */
export async function findRoadCouriers(input: Readonly<{
  pickupPin: string;
  deliveryPin: string;
  parcel: Parcel;
  declaredValueMinor: number;
}>): Promise<RoadCourier[]> {
  const query = new URLSearchParams({
    pickup_postcode: input.pickupPin,
    delivery_postcode: input.deliveryPin,
    cod: "0",
    mode: "Surface",
    weight: kilograms(input.parcel.weightGrams),
    length: String(input.parcel.lengthCm),
    breadth: String(input.parcel.breadthCm),
    height: String(input.parcel.heightCm),
    declared_value: String(Math.ceil(input.declaredValueMinor / 100)),
  });
  const body = read(
    z.object({ data: z.object({ available_courier_companies: z.array(z.unknown()) }).nullish() }),
    await call("GET", `/courier/serviceability/?${query}`),
  );
  return (body.data?.available_courier_companies ?? [])
    .flatMap((row) => {
      const parsed = courierSchema.safeParse(row);
      return parsed.success && parsed.data.is_surface && !parsed.data.blocked ? [parsed.data] : [];
    })
    .map((row) => ({
      id: row.courier_company_id,
      name: row.courier_name,
      rateMinor: Math.round(row.rate * 100),
      expectedBy: row.etd?.trim() || null,
    }))
    .sort((left, right) => left.rateMinor - right.rateMinor);
}

export function kilograms(grams: number): string {
  return (grams / 1000).toFixed(3);
}

/** The verified pickup address: the primary one, or the only one. */
export async function readPickupLocation(): Promise<{ name: string; pin: string }> {
  const body = read(
    z.object({ data: z.object({ shipping_address: z.array(z.object({
      pickup_location: z.string().trim().min(1),
      pin_code: z.union([z.string(), z.number()]).transform(String),
      phone_verified: z.union([z.number(), z.boolean()]).nullish(),
      is_primary_location: z.union([z.number(), z.boolean()]).nullish(),
    })) }) }),
    await call("GET", "/settings/company/pickup"),
  );
  const verified = body.data.shipping_address.filter((address) => address.phone_verified);
  const chosen = verified.find((address) => address.is_primary_location) ?? (verified.length === 1 ? verified[0] : undefined);
  if (!chosen) throw new CommerceRefusal("Shiprocket has no verified main pickup address. Add and verify it in the Shiprocket panel.");
  return { name: chosen.pickup_location, pin: chosen.pin_code };
}

export type ShiprocketOrderInput = Readonly<{
  reference: string;
  orderDate: string;
  pickupLocation: string;
  customer: Readonly<{ name: string; email: string; phone: string; address: string; addressLine2: string; city: string; state: string; pin: string }>;
  items: ReadonlyArray<Readonly<{ name: string; sku: string; units: number; unitPriceMinor: number }>>;
  subtotalMinor: number;
  parcel: Parcel;
}>;

export type ShiprocketOrder = { orderId: string; shipmentId: string };

/** Creates a prepaid order. An existing reference is never duplicated by Shiprocket. */
export async function createShiprocketOrder(input: ShiprocketOrderInput): Promise<ShiprocketOrder> {
  const { customer, parcel } = input;
  const body = read(z.object({ order_id: id, shipment_id: id }), await call("POST", "/orders/create/adhoc", {
    order_id: input.reference,
    order_date: input.orderDate,
    pickup_location: input.pickupLocation,
    billing_customer_name: customer.name,
    billing_last_name: "",
    billing_address: customer.address,
    billing_address_2: customer.addressLine2,
    billing_city: customer.city,
    billing_pincode: customer.pin,
    billing_state: customer.state,
    billing_country: "India",
    billing_email: customer.email,
    billing_phone: customer.phone,
    shipping_is_billing: true,
    order_items: input.items.map((item) => ({
      name: item.name,
      sku: item.sku,
      units: item.units,
      selling_price: item.unitPriceMinor / 100,
    })),
    payment_method: "Prepaid",
    sub_total: input.subtotalMinor / 100,
    length: parcel.lengthCm,
    breadth: parcel.breadthCm,
    height: parcel.heightCm,
    weight: Number(kilograms(parcel.weightGrams)),
  }));
  return { orderId: body.order_id, shipmentId: body.shipment_id };
}

const CANCELLED_ORDER_STATUSES = new Set(["CANCELED", "CANCELLED", "CANCELLATION REQUESTED"]);

/** Finds our order by its reference, after a create whose answer was lost. */
export async function findShiprocketOrder(reference: string): Promise<ShiprocketOrder | null> {
  const body = read(
    z.object({ data: z.array(z.object({
      id,
      channel_order_id: z.union([z.string(), z.number()]).transform(String),
      shipments: z.array(z.object({ id })),
    })).nullish() }),
    await call("GET", `/orders?${new URLSearchParams({ search: reference, per_page: "20" })}`),
  );
  const match = (body.data ?? []).find((order) => order.channel_order_id === reference);
  const shipment = match?.shipments[0];
  return match && shipment ? { orderId: match.id, shipmentId: shipment.id } : null;
}

export type ShiprocketOrderState = { isCancelled: boolean; awb: string | null; courierId: string | null; courierName: string | null };

export async function readShiprocketOrder(orderId: string): Promise<ShiprocketOrderState> {
  const shipmentSchema = z.object({ awb: optionalText, courier: optionalText, courier_id: optionalText });
  const body = read(
    z.object({ data: z.object({
      status: z.string(),
      shipments: z.union([shipmentSchema, z.array(shipmentSchema)]).nullish(),
    }) }),
    await call("GET", `/orders/show/${orderId}`),
  );
  const shipment = Array.isArray(body.data.shipments) ? body.data.shipments[0] : body.data.shipments;
  return {
    isCancelled: CANCELLED_ORDER_STATUSES.has(body.data.status.trim().toUpperCase()),
    awb: shipment?.awb ?? null,
    courierId: shipment?.courier_id ?? null,
    courierName: shipment?.courier ?? null,
  };
}

export type AssignedAwb = { awb: string; courierId: string; courierName: string };

/** Asks for an AWB from one named courier. Shiprocket may answer 200 and still refuse. */
export async function assignAwb(shipmentId: string, courierId: string): Promise<AssignedAwb> {
  const answer = await call("POST", "/courier/assign/awb", { shipment_id: shipmentId, courier_id: courierId });
  const assigned = z.object({
    awb_assign_status: z.literal(1),
    response: z.object({ data: z.object({
      awb_code: z.union([z.string(), z.number()]).transform(String).pipe(z.string().trim().min(1).max(100)),
      courier_company_id: id,
      courier_name: z.string().trim().min(1).max(100),
    }) }),
  }).safeParse(answer);
  if (assigned.success) {
    const { data } = assigned.data.response;
    return { awb: data.awb_code, courierId: data.courier_company_id, courierName: data.courier_name };
  }
  const refused = z.object({
    message: z.string().optional(),
    response: z.object({ data: z.object({ awb_assign_error: z.string().optional() }).optional() }).optional(),
  }).safeParse(answer);
  const reason = refused.success ? providerReason({ message: refused.data.response?.data?.awb_assign_error ?? refused.data.message }) : "";
  throw new ShiprocketError(
    reason ? `Shiprocket gave no tracking number: ${reason}` : "Shiprocket gave no tracking number. Check the wallet balance and the order in the Shiprocket panel.",
    false,
  );
}

/** Cancels the order and any AWB on it. A repeat of a finished cancel is harmless. */
export async function cancelShiprocketOrder(orderId: string): Promise<void> {
  try {
    await call("POST", "/orders/cancel", { ids: [Number(orderId)] });
  } catch (error) {
    if (!(error instanceof ShiprocketError)) throw error;
    // Already cancelled in the panel, or the answer was lost: the order decides.
    if (!(await readShiprocketOrder(orderId)).isCancelled) throw error;
    return;
  }
  if (!(await readShiprocketOrder(orderId)).isCancelled) {
    throw new ShiprocketError("Shiprocket has not cancelled this booking yet. Wait a minute and try again.", false);
  }
}

export async function requestPickup(shipmentId: string): Promise<string | null> {
  const body = read(
    z.object({ pickup_status: z.coerce.number(), response: z.object({ pickup_scheduled_date: optionalText }).nullish() }),
    await call("POST", "/courier/generate/pickup", { shipment_id: [Number(shipmentId)] }),
  );
  if (body.pickup_status !== 1) throw new ShiprocketError("Shiprocket did not confirm the pickup. Check it in the Shiprocket panel.", false);
  return body.response?.pickup_scheduled_date ?? null;
}

/** The label PDF's address. Shiprocket makes it anew each time, so it is not stored. */
export async function createLabel(shipmentId: string): Promise<string> {
  const body = read(
    z.object({ label_created: z.coerce.number(), label_url: z.string().optional() }),
    await call("POST", "/courier/generate/label", { shipment_id: [Number(shipmentId)] }),
  );
  if (body.label_created !== 1 || !body.label_url || !URL.canParse(body.label_url) || new URL(body.label_url).protocol !== "https:") {
    throw new ShiprocketError("Shiprocket has no label for this parcel yet. Try again in a minute.", false);
  }
  return body.label_url;
}

export type CarrierUpdate = { statusId: number; label: string; location: string | null; occurredAt: string };

/** The latest courier status, or null while the courier has reported nothing. */
export async function trackAwb(awb: string): Promise<CarrierUpdate | null> {
  const body = read(
    z.object({ tracking_data: z.object({
      track_status: z.coerce.number(),
      shipment_status: z.coerce.number().int().nullish(),
      shipment_track: z.array(z.object({ awb_code: optionalText, current_status: optionalText })).nullish(),
      shipment_track_activities: z.array(z.object({ date: optionalText, location: optionalText })).nullish(),
    }) }),
    await call("GET", `/courier/track/awb/${encodeURIComponent(awb)}`),
  ).tracking_data;
  const track = body.shipment_track?.[0];
  if (body.track_status !== 1 || !body.shipment_status) return null;
  if (track?.awb_code && track.awb_code !== awb) throw new ShiprocketError("Shiprocket answered for another parcel.", false);
  const latest = body.shipment_track_activities?.[0];
  return {
    statusId: body.shipment_status,
    label: (track?.current_status ?? `Status ${body.shipment_status}`).slice(0, 200),
    location: latest?.location?.slice(0, 200) ?? null,
    occurredAt: latest?.date ?? "",
  };
}

export function shiprocketTrackingUrl(awb: string): string {
  return `https://shiprocket.co/tracking/${encodeURIComponent(awb)}`;
}

const CARRIER_STATUSES: Readonly<Partial<Record<ShipmentStatus, readonly number[]>>> = {
  booked: [1, 2, 3, 4, 5, 11, 15, 19, 27],
  shipped: [6, 18, 38, 42],
  out_for_delivery: [17],
  delivery_failed: [21],
  delivered: [7],
  rto: [9, 10, 14, 40, 41, 46, 78],
};

/** Our status for a Shiprocket `shipment_status` id; null needs a person to look. */
export function statusFromCarrier(statusId: number): ShipmentStatus | null {
  for (const [status, ids] of Object.entries(CARRIER_STATUSES)) {
    if (ids.includes(statusId)) return status as ShipmentStatus;
  }
  return null;
}

const AUTOMATIC_MOVES: Readonly<Partial<Record<ShipmentStatus, readonly ShipmentStatus[]>>> = {
  booked: ["shipped", "out_for_delivery", "delivery_failed", "delivered", "rto"],
  shipped: ["out_for_delivery", "delivery_failed", "delivered", "rto"],
  out_for_delivery: ["delivery_failed", "delivered", "rto"],
  delivery_failed: ["out_for_delivery", "delivered", "rto"],
};

/**
 * The saves that take a parcel to the courier's status. It never moves back,
 * and a booked parcel is recorded as shipped first, so the order and the
 * customer's emails follow the usual order.
 */
export function stepsToCarrierStatus(saved: ShipmentStatus, reported: ShipmentStatus | null): ShipmentStatus[] {
  if (!reported || !AUTOMATIC_MOVES[saved]?.includes(reported)) return [];
  return saved === "booked" && reported !== "shipped" ? ["shipped", reported] : [reported];
}
