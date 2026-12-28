/**
 * The one validator for a serviceable PIN code (COM-ADR-035, COM-ADR-042).
 * The Ops bulk import, the Ops single-PIN form and the reviewed catalog
 * importer all call it, so none of them can admit a PIN outside
 * `deliverableStateCodes`. The database CHECKs enforce shape.
 *
 * Pure: no database access, safe to import from unit tests.
 */
import { resolveIndianState, type IndianStateCode } from "./indian-states";
import {
  deliverableStateCodes,
  serviceabilityCouriers,
  serviceabilityDeliveryDayLimits,
  type ServiceabilityCourier,
} from "./schema/commerce";

export const serviceablePostalCodePattern = /^[1-9][0-9]{5}$/;

export const unknownStateMessage = "State must be the name or code of an Indian state or union territory.";

export type ServiceabilityRowInput = Readonly<{
  postalCode: string;
  state: string;
  district: string;
  courier: string;
  minDays: string;
  maxDays: string;
}>;

export type ServiceabilityRow = Readonly<{
  postalCode: string;
  stateCode: IndianStateCode;
  district: string | null;
  courier: ServiceabilityCourier;
  deliveryMinBusinessDays: number;
  deliveryMaxBusinessDays: number;
}>;

export type ServiceabilityRowResult =
  | Readonly<{ ok: true; row: ServiceabilityRow }>
  | Readonly<{ ok: false; errors: readonly string[] }>;

export function resolveDeliverableState(value: string): IndianStateCode | null {
  const code = resolveIndianState(value);
  return code && deliverableStateCodes.includes(code) ? code : null;
}

export function resolveServiceabilityCourier(value: string): ServiceabilityCourier | null {
  const normalized = value.trim().toLowerCase();
  return (serviceabilityCouriers as readonly string[]).includes(normalized)
    ? normalized as ServiceabilityCourier
    : null;
}

function parseDays(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** Validates one PIN row and returns every problem, not only the first. */
export function validateServiceabilityRow(input: ServiceabilityRowInput): ServiceabilityRowResult {
  const errors: string[] = [];
  const postalCode = input.postalCode.trim();
  if (!serviceablePostalCodePattern.test(postalCode)) {
    errors.push("PIN code must be 6 digits and cannot start with 0.");
  }

  const stateCode = resolveDeliverableState(input.state);
  if (!stateCode) errors.push(unknownStateMessage);

  const district = input.district.trim().replace(/\s+/g, " ");
  if (district.length > 120) errors.push("District must be 120 characters or fewer.");

  const courier = resolveServiceabilityCourier(input.courier);
  if (!courier) errors.push("Courier must be shiprocket or manual.");

  const { minimum, maximum } = serviceabilityDeliveryDayLimits;
  const minDays = parseDays(input.minDays);
  const maxDays = parseDays(input.maxDays);
  if (minDays === null || maxDays === null || minDays < minimum || maxDays > maximum || minDays > maxDays) {
    errors.push(`Delivery days must be whole numbers with ${minimum} ≤ minimum ≤ maximum ≤ ${maximum}.`);
  }

  if (errors.length > 0 || !stateCode || !courier || minDays === null || maxDays === null) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    row: {
      postalCode,
      stateCode,
      district: district || null,
      courier,
      deliveryMinBusinessDays: minDays,
      deliveryMaxBusinessDays: maxDays,
    },
  };
}
