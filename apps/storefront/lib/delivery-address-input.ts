import { indianStateCodes } from "@perfume-aura/db/indian-states";
import { z } from "zod";
import { addressTypes } from "./delivery-address";

function toIndianMobile(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  const nationalNumber = digits.startsWith("91") && digits.length === 12
    ? digits.slice(2)
    : digits;
  return /^[6-9][0-9]{9}$/.test(nationalNumber) ? `+91${nationalNumber}` : null;
}

const mobileNumber = z.string("Enter a valid Indian mobile number").trim()
  .transform((value, context) => {
    const phone = toIndianMobile(value);
    if (phone) return phone;
    context.addIssue({ code: "custom", message: "Enter a valid Indian mobile number" });
    return z.NEVER;
  });

const optionalMobileNumber = z.string().trim().nullish().transform((value, context) => {
  if (!value) return null;
  const phone = toIndianMobile(value);
  if (phone) return phone;
  context.addIssue({ code: "custom", message: "Enter a valid alternate mobile number, or leave it empty" });
  return z.NEVER;
});

function requiredText(min: number, max: number, message: string) {
  return z.string(message).trim().min(min, message).max(max, `Use ${max} characters or fewer`);
}

const addressFields = {
  addressType: z.enum(addressTypes).default("home"),
  recipientName: requiredText(2, 160, "Enter the recipient's full name"),
  phone: mobileNumber,
  alternatePhone: optionalMobileNumber,
  addressLine1: requiredText(5, 240, "Enter the house, flat or building"),
  addressLine2: requiredText(2, 240, "Enter the area, street or locality"),
  landmark: z.string().trim().max(160, "Use 160 characters or fewer for the landmark").nullish()
    .transform((value) => value || null),
  city: requiredText(2, 120, "Enter the city or district"),
  stateCode: z.preprocess((value) => value || undefined, z.enum(indianStateCodes, "Choose the state").optional()),
  postalCode: z.string("Enter a 6-digit PIN code").trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit PIN code"),
};

const phonesDiffer = (address: Readonly<{ phone: string; alternatePhone: string | null }>) =>
  address.phone !== address.alternatePhone;
const phonesDifferIssue = {
  path: ["alternatePhone"],
  message: "Use a different alternate mobile number, or leave it empty",
};

/**
 * What a customer may type. The state is optional here because the PIN list
 * decides it (COM-ADR-042); a posted one counts only while that list is closed.
 */
export const deliveryAddressInputSchema = z.object(addressFields, "Check the address details").refine(phonesDiffer, phonesDifferIssue);

export const savedAddressInputSchema = z.object({
  ...addressFields,
  isDefault: z.boolean().default(false),
}, "Check the address details").refine(phonesDiffer, phonesDifferIssue);
