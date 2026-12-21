// Delivery address shapes and labels shared by the server and the browser.
// Kept free of database and zod imports so client components can use it.
import type { IndianStateCode } from "@perfume-aura/db";

export const addressTypes = ["home", "work", "other"] as const;
export type AddressType = (typeof addressTypes)[number];

export const addressTypeLabels: Readonly<Record<AddressType, string>> = {
  home: "Home",
  work: "Work",
  other: "Other",
};

/** Display names for the ISO 3166-2:IN codes the address book stores. */
export const indianStateNames: Readonly<Record<IndianStateCode, string>> = {
  AN: "Andaman and Nicobar Islands",
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CG: "Chhattisgarh",
  CH: "Chandigarh",
  DH: "Dadra and Nagar Haveli and Daman and Diu",
  DL: "Delhi",
  GA: "Goa",
  GJ: "Gujarat",
  HP: "Himachal Pradesh",
  HR: "Haryana",
  JH: "Jharkhand",
  JK: "Jammu and Kashmir",
  KA: "Karnataka",
  KL: "Kerala",
  LA: "Ladakh",
  LD: "Lakshadweep",
  MH: "Maharashtra",
  ML: "Meghalaya",
  MN: "Manipur",
  MP: "Madhya Pradesh",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  PB: "Punjab",
  PY: "Puducherry",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TN: "Tamil Nadu",
  TR: "Tripura",
  TS: "Telangana",
  UK: "Uttarakhand",
  UP: "Uttar Pradesh",
  WB: "West Bengal",
};

/** New addresses are always in the one state we deliver to (COM-ADR-035). */
export const newAddressStateCode = "TS" satisfies IndianStateCode;

export type DeliveryAddress = Readonly<{
  addressType: AddressType;
  recipientName: string;
  phone: string;
  alternatePhone: string | null;
  addressLine1: string;
  addressLine2: string;
  landmark: string | null;
  city: string;
  stateCode: IndianStateCode;
  postalCode: string;
}>;

export type SavedAddress = DeliveryAddress & Readonly<{
  id: string;
  isDefault: boolean;
  /** ISO time of the last edit; checkout sends it back to prove what was shown. */
  updatedAt: string;
}>;

/** The address as printed lines, without the recipient's name or phone. */
export function addressLines(address: DeliveryAddress): string[] {
  return [
    address.addressLine1,
    address.addressLine2,
    ...(address.landmark ? [`Landmark: ${address.landmark}`] : []),
    `${address.city}, ${indianStateNames[address.stateCode]} ${address.postalCode}`,
  ];
}
