import {
  perfumeAuraGoogleMapsListingUrl,
  perfumeAuraInstagramUrl,
  perfumeAuraJustdialUrl,
  perfumeAuraStoreCoordinates,
  perfumeAuraStoreName,
  perfumeAuraStorePostalAddress,
} from "./store-location";
import { whatsappContactNumber } from "./whatsapp-contact";

/**
 * The Kondapur store as a schema.org node. It carries only facts the site
 * already shows visitors. Opening hours stay out until the owner confirms
 * them, and review ratings stay out because they belong to Google.
 */
export function createStoreStructuredData(origin: string) {
  return {
    "@type": "Store",
    "@id": `${origin}/#store`,
    name: perfumeAuraStoreName,
    url: origin,
    telephone: `+${whatsappContactNumber}`,
    address: { "@type": "PostalAddress", ...perfumeAuraStorePostalAddress },
    geo: { "@type": "GeoCoordinates", ...perfumeAuraStoreCoordinates },
    hasMap: perfumeAuraGoogleMapsListingUrl,
    sameAs: [perfumeAuraInstagramUrl, perfumeAuraJustdialUrl],
    parentOrganization: { "@id": `${origin}/#organization` },
  } as const;
}
