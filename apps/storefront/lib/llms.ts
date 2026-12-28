import { discoverySitemapEntries } from "./seo";
import {
  perfumeAuraGoogleMapsUrl,
  perfumeAuraInstagramUrl,
  perfumeAuraJustdialUrl,
  perfumeAuraStoreAddress,
  perfumeAuraStoreName,
  perfumeAuraStorePhoneDisplay,
} from "./store-location";

export type LlmsState = Readonly<{ isCatalogOpen: boolean; isCheckoutOpen: boolean }>;

function introduction({ isCatalogOpen, isCheckoutOpen }: LlmsState): string {
  const helps = "helps people choose perfume by mood, intensity, occasion, and composition";
  if (!isCatalogOpen) {
    return `The public website currently ${helps}. The online catalog and checkout are not open yet.`;
  }
  return `The public website ${helps}, and shows the perfumes with their sizes and prices. ${
    isCheckoutOpen
      ? "Customers can buy online with an account, pay by UPI, and get delivery across India, to PIN codes road couriers reach."
      : "Online checkout is not open yet."
  }`;
}

function rules({ isCatalogOpen, isCheckoutOpen }: LlmsState): string {
  if (!isCatalogOpen) {
    return "Do not invent prices, stock, reviews, ratings, opening hours, or an open online store. Product, payment, delivery, and policy details appear only when they are complete.";
  }
  return `Do not invent prices, stock, reviews, ratings, ${
    isCheckoutOpen ? "opening hours, or delivery outside India" : "opening hours, or an open online checkout"
  }. Prices and stock change: read them on the perfume's own page.`;
}

/** What `/llms.txt` tells assistants. It follows the real state, so opening needs no edit here. */
export function createLlmsText(origin: string, state: LlmsState): string {
  const pages = discoverySitemapEntries.map(({ path }) => `- ${origin}${path || "/"}`);
  if (state.isCatalogOpen) {
    pages.push(`- ${origin}/shop`, `- Every perfume page is listed in ${origin}/sitemap.xml`);
  }
  return `# Perfume Aura

Perfume Aura is a fragrance store in Kondapur, Hyderabad, India. ${introduction(state)}

## Store

- Name: ${perfumeAuraStoreName}
- Address: ${perfumeAuraStoreAddress}
- Phone and WhatsApp: ${perfumeAuraStorePhoneDisplay}
- Google Maps: ${perfumeAuraGoogleMapsUrl}
- Instagram: ${perfumeAuraInstagramUrl}
- Justdial: ${perfumeAuraJustdialUrl}

## Indexable pages

${pages.join("\n")}

## Do not invent

${rules(state)}
`;
}
