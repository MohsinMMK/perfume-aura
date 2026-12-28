import {
  and,
  db,
  deliverableStateCodes,
  eq,
  inArray,
  serviceablePostalCodePattern,
  shippingServiceability,
  sql,
  type IndianStateCode,
  type ServiceabilityCourier,
} from "@perfume-aura/db";
import { isCheckoutReleaseApproved } from "./catalog-policy";
import type { SavedAddress } from "./delivery-address";

/** Why an address cannot be delivered to: its PIN is not on the list, or the list names another state. */
export const outsideDeliveryAreaCustomerMessage = "We do not deliver to this address yet. Check its PIN code and state.";

export type ServiceablePin = Readonly<{
  stateCode: IndianStateCode;
  /** From the imported PIN list; not every row names one. */
  district: string | null;
  courier: ServiceabilityCourier;
  deliveryMinBusinessDays: number;
  deliveryMaxBusinessDays: number;
}>;

type Reader = Pick<typeof db, "select">;

/**
 * The one serviceability rule checkout and the PIN check share: an active PIN
 * in a deliverable state with a courier. Anything else — unknown, inactive, a
 * legacy row without a courier or state — is not serviceable, and callers must
 * not tell those cases apart publicly.
 */
export async function findServiceablePin(reader: Reader, postalCode: string): Promise<ServiceablePin | null> {
  if (!serviceablePostalCodePattern.test(postalCode)) return null;
  const [row] = await reader.select({
    stateCode: shippingServiceability.stateCode,
    district: shippingServiceability.district,
    courier: shippingServiceability.courier,
    deliveryMinBusinessDays: shippingServiceability.deliveryMinBusinessDays,
    deliveryMaxBusinessDays: shippingServiceability.deliveryMaxBusinessDays,
  }).from(shippingServiceability).where(and(
    eq(shippingServiceability.postalCode, postalCode),
    eq(shippingServiceability.active, true),
    inArray(shippingServiceability.stateCode, [...deliverableStateCodes]),
    sql`${shippingServiceability.courier} IS NOT NULL`,
  )).limit(1);
  if (!row?.courier || !row.stateCode) return null;
  return {
    stateCode: row.stateCode,
    district: row.district,
    courier: row.courier,
    deliveryMinBusinessDays: row.deliveryMinBusinessDays,
    deliveryMaxBusinessDays: row.deliveryMaxBusinessDays,
  };
}

/** The courier name stored on the checkout address snapshot. */
export function courierLabel(courier: ServiceabilityCourier): string {
  return courier === "manual" ? "Own rider" : "Shiprocket";
}

export type PinCheckResponse =
  | Readonly<{ deliverable: true; minDays: number; maxDays: number }>
  | Readonly<{ deliverable: false; minDays: null; maxDays: null }>;

/** The whole public answer: yes/no and the day range. No courier, state or district. */
export function pinCheckResponse(pin: ServiceablePin | null): PinCheckResponse {
  return pin
    ? { deliverable: true, minDays: pin.deliveryMinBusinessDays, maxDays: pin.deliveryMaxBusinessDays }
    : { deliverable: false, minDays: null, maxDays: null };
}

export type DeliveryAreaResponse = PinCheckResponse & Readonly<{
  district: string | null;
  stateCode: IndianStateCode | null;
}>;

/** The signed-in answer adds the district and state, so an address form can fill them in. */
export function deliveryAreaResponse(pin: ServiceablePin | null): DeliveryAreaResponse {
  return { ...pinCheckResponse(pin), district: pin?.district ?? null, stateCode: pin?.stateCode ?? null };
}

/**
 * The delivery answer for each saved address, by address id. An address saved
 * for another state is outside the area whatever its PIN says.
 */
export async function deliveryAreaByAddress(
  reader: Reader,
  addresses: readonly Pick<SavedAddress, "id" | "postalCode" | "stateCode">[],
): Promise<Record<string, DeliveryAreaResponse>> {
  return Object.fromEntries(await Promise.all(addresses.map(async (address) => {
    const pin = await findServiceablePin(reader, address.postalCode);
    return [address.id, deliveryAreaResponse(pin?.stateCode === address.stateCode ? pin : null)] as const;
  })));
}

/**
 * The PIN check answers only once the catalog is public and checkout is
 * approved, the same planes that publish the delivery policy.
 */
export function isPinCheckAvailable(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return Boolean(environment.DATABASE_URL) && isCheckoutReleaseApproved(environment);
}
