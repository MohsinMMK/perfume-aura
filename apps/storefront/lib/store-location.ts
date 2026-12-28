import {
  whatsappContactDisplayNumber,
  whatsappContactNumber,
} from "./whatsapp-contact";

export const perfumeAuraGoogleMapsUrl =
  "https://maps.app.goo.gl/Mnba77B4UzNFZykF8";

/** The full Google Maps place page (overview, not a single tab). */
export const perfumeAuraGoogleMapsListingUrl =
  "https://www.google.com/maps/place/Perfume+Aura+Hyderabad/@17.4614136,78.352659,17z/data=!3m1!4b1!4m6!3m5!1s0x3bcb93928c9d837d:0xe84738df06a27602!8m2!3d17.4614136!4d78.352659!16s%2Fg%2F11y_zk9rcd";

export const perfumeAuraInstagramUrl =
  "https://www.instagram.com/perfume.aura.hyd/";

export const perfumeAuraJustdialUrl =
  "https://www.justdial.com/Hyderabad/Perfume-Aura-Store-Kondapur/040PXX40-XX40-260325044214-P8Z8_BZDET";

/** One source for the visible address and the store's structured data. */
export const perfumeAuraStorePostalAddress = {
  streetAddress:
    "Shop No. 1, 57/10-A, Ground Floor, Masjid Banda Road, Sri Ram Nagar, Kondapur",
  addressLocality: "Hyderabad",
  addressRegion: "Telangana",
  postalCode: "500084",
  addressCountry: "IN",
} as const;

export const perfumeAuraStoreAddress =
  `${perfumeAuraStorePostalAddress.streetAddress}, ${perfumeAuraStorePostalAddress.addressLocality}, ${perfumeAuraStorePostalAddress.addressRegion} ${perfumeAuraStorePostalAddress.postalCode}`;

/** The pin on the Google Maps listing above. */
export const perfumeAuraStoreCoordinates = {
  latitude: 17.4614136,
  longitude: 78.352659,
} as const;

export const perfumeAuraStoreName = "Perfume Aura Hyderabad";

/** The store line is the public WhatsApp number. */
export const perfumeAuraStorePhoneUrl = `tel:+${whatsappContactNumber}`;
export const perfumeAuraStorePhoneDisplay = whatsappContactDisplayNumber;
