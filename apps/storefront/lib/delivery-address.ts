// Delivery address shapes and labels shared by the server and the browser.
// Kept free of database and zod imports so client components can use it.
import { indianStateNames, type IndianStateCode } from "@perfume-aura/db/indian-states";

export const addressTypes = ["home", "work", "other"] as const;
export type AddressType = (typeof addressTypes)[number];

export const addressTypeLabels: Readonly<Record<AddressType, string>> = {
  home: "Home",
  work: "Work",
  other: "Other",
};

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
