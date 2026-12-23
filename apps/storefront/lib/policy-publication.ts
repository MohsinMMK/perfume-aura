import { perfumeAuraStoreAddress } from "./store-location";
import { whatsappContactDisplayNumber } from "./whatsapp-contact";

/**
 * Who operates the shop, as Cashfree and the Consumer Protection
 * (E-Commerce) Rules require it on the site. The legal name comes from the
 * root-owned runtime env so it is never committed.
 */
export type PolicyOperator = Readonly<{
  legalName: string;
  tradeName: "Perfume Aura";
  address: string;
  supportEmail: "support@perfumeaura.com";
  phone: string;
}>;

export const policyEffectiveDate = "24 December 2026";

/**
 * Policies publish only when the owner has approved the text
 * (`STOREFRONT_POLICIES_PUBLISHED=true`) and supplied the operator's legal
 * name. Checkout has its own, separate gates.
 */
export function resolvePolicyOperator(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): PolicyOperator | null {
  if (environment.STOREFRONT_POLICIES_PUBLISHED !== "true") return null;
  const legalName = environment.STOREFRONT_OPERATOR_LEGAL_NAME?.trim();
  if (!legalName || legalName.length > 120 || /[<>{}]/u.test(legalName)) return null;
  return {
    legalName,
    tradeName: "Perfume Aura",
    address: perfumeAuraStoreAddress,
    supportEmail: "support@perfumeaura.com",
    phone: whatsappContactDisplayNumber,
  };
}
