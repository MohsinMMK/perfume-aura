import { deliveryFeeText, freeDeliveryFromText } from "./order-totals";
import {
  perfumeAuraGoogleMapsUrl,
  perfumeAuraStoreAddress,
} from "./store-location";

export type FaqItem = Readonly<{ question: string; answer: string; href?: string; linkLabel?: string }>;

/** Answers follow the real checkout and policy state, so opening either needs no edit here. */
export function createFaqItems(isCheckoutOpen: boolean, arePoliciesPublished = false): readonly FaqItem[] {
  return [
    {
      question: "What is Perfume Aura?",
      answer:
        isCheckoutOpen
          ? "Perfume Aura is a fragrance store in Kondapur, Hyderabad. Explore the Inspired Series and Signature Series on this website, then buy online for delivery across India or visit the store."
          : "Perfume Aura is a fragrance store in Kondapur, Hyderabad. The website lets visitors explore the Inspired Series and Signature Series and learn how to choose a scent. Contact the store on WhatsApp for current product details; online checkout is not available.",
    },
    {
      question: "Where is the Perfume Aura Hyderabad store?",
      answer: `The store is at ${perfumeAuraStoreAddress}. The official Google Maps listing identifies perfumeaura.com as the store website.`,
      href: perfumeAuraGoogleMapsUrl,
      linkLabel: "Open Perfume Aura Hyderabad in Google Maps",
    },
    {
      question: "How do I choose a perfume?",
      answer:
        "Start with the mood you want, then compare fragrance family, intensity, and the occasions when you expect to wear it. Test one perfume at a time on clean skin and notice how it changes before deciding.",
    },
    {
      question: "What do top, heart, and base notes mean?",
      answer:
        "Top notes shape the opening, heart notes form the central character, and base notes are the later foundation. The complete composition matters more than choosing from one note in isolation.",
    },
    {
      question: "Should I test perfume on paper or skin?",
      answer:
        "Paper is useful for a first comparison. A careful skin test gives better personal context because warmth, environment, and perception can change how a composition feels to you.",
    },
    {
      question: "Is the online store open?",
      answer:
        isCheckoutOpen
          ? "Yes. Sign in, check your PIN code, and pay by UPI. We deliver across India by road."
          : `Not yet. Online checkout is not available while product, payment${arePoliciesPublished ? " and delivery" : ", delivery, and policy"} details are being completed.`,
    },
    {
      question: isCheckoutOpen ? "Which sizes can I buy?" : "Which sizes are planned?",
      answer:
        isCheckoutOpen
          ? "Inspired Series scents come in 30 ml, 50 ml, and 100 ml. Signature Series scents come in 50 ml and 105 ml. Each product page shows the sizes in stock."
          : "Standard scents are planned in 30 ml, 50 ml, and 100 ml. Signature scents are planned in 50 ml and 105 ml. No 10 ml product or discovery set is available for sale.",
    },
    {
      question: isCheckoutOpen ? "How do I pay?" : "How will payments work?",
      answer:
        isCheckoutOpen
          ? "You pay by UPI through Cashfree when you order. Google Pay and other supported UPI apps may appear when available for your device. Cash on delivery is not offered."
          : "Checkout will be prepaid through Cashfree UPI. Google Pay and other supported UPI apps may appear when available for your device. Cash on delivery will not be offered. Payment is not available yet.",
    },
    {
      question: isCheckoutOpen ? "Where do you deliver?" : "Where will you deliver?",
      answer:
        isCheckoutOpen
          ? `We deliver across India, to the PIN codes our road couriers reach. Delivery costs ${deliveryFeeText}, and is free on orders of ${freeDeliveryFromText} or more. Enter your PIN code on a product page to see its delivery estimate.`
          : arePoliciesPublished
            ? `We will deliver across India, to the PIN codes our road couriers reach. It will cost ${deliveryFeeText}, and be free on orders of ${freeDeliveryFromText} or more. The Shipping page has the details.`
            : "We will deliver across India by road. Fees, courier details, and delivery estimates will be published with the shipping policy.",
    },
  ];
}
