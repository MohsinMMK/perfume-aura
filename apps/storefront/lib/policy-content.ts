import { formatMoney } from "./money";
import type { PolicyOperator } from "./policy-publication";

/** Locked commerce values (docs/COMMERCE.md, Operating policies). */
const flatShipping = formatMoney({ currency: "INR", amountMinor: 9_900 });
const freeShippingThreshold = formatMoney({ currency: "INR", amountMinor: 99_900 });
const deliveryRange = "1 to 15 business days";
const returnWindowDays = 7;

export type PolicyBlock = string | Readonly<{ list: readonly string[] }>;
export type PolicySection = Readonly<{ heading: string; blocks: readonly PolicyBlock[] }>;
export type PolicyDocument = Readonly<{ title: string; intro: string; sections: readonly PolicySection[] }>;

function operatorLine(operator: PolicyOperator): string {
  return `This website is operated by ${operator.legalName}, trading as ${operator.tradeName}, ${operator.address} ("Perfume Aura", "we", "us").`;
}

function contactSection(operator: PolicyOperator, heading = "Contact and grievances"): PolicySection {
  return {
    heading,
    blocks: [
      `Email ${operator.supportEmail} or call or WhatsApp ${operator.phone}. You can also visit the store at ${operator.address}.`,
      `Grievance Officer: ${operator.legalName}, ${operator.tradeName}, ${operator.address}. Email ${operator.supportEmail}, phone ${operator.phone}. We acknowledge every complaint within 48 hours and aim to resolve it within one month of receiving it.`,
    ],
  };
}

export function termsDocument(operator: PolicyOperator): PolicyDocument {
  return {
    title: "Terms",
    intro: "The terms for buying from Perfume Aura online. Please read them before you place an order.",
    sections: [
      { heading: "Who we are", blocks: [operatorLine(operator), "By placing an order you agree to these terms, our Shipping, Returns and Privacy policies."] },
      {
        heading: "Who can order",
        blocks: ["You must be at least 18 years old and able to enter a binding contract under Indian law. You are responsible for keeping your account secure and the details you give us accurate."],
      },
      {
        heading: "Where we deliver",
        blocks: ["We currently deliver only to PIN codes in Telangana. Checkout confirms whether your PIN code is serviceable before you pay. Orders cannot be placed for delivery outside Telangana."],
      },
      {
        heading: "Our products",
        blocks: [
          "Every Perfume Aura fragrance is our own composition, filled and sold by us.",
          'Products named "Inspired by" a brand or perfume describe the scent style that inspired our composition. They are not that brand\'s product, are not made, endorsed or sponsored by it, and we have no affiliation with it. All trademarks belong to their owners and are used only to describe the scent.',
          "Scent perception varies with skin, climate and wear. Descriptions, notes and photographs are a guide, not a guarantee of how a fragrance will smell on you.",
        ],
      },
      {
        heading: "Safe use",
        blocks: [{ list: [
          "For external use only. Patch-test on a small area of skin first and stop using it if irritation occurs.",
          "Perfume contains alcohol and is flammable. Keep it away from flames, heat and direct sunlight.",
          "Keep out of reach of children. Avoid contact with eyes and broken skin.",
        ] }],
      },
      {
        heading: "Prices",
        blocks: [
          `Prices are in Indian rupees and are the full price of the product. Delivery costs ${flatShipping} for orders below ${freeShippingThreshold} and is free at or above it. Checkout shows the total, including delivery, before you pay.`,
          "Perfume Aura is not currently registered under GST, so no GST is charged or shown on your order or invoice.",
          "If a product is listed at an obviously wrong price, we may cancel the order before dispatch and refund you in full.",
        ],
      },
      {
        heading: "Payment",
        blocks: [
          "Orders are prepaid through UPI, processed by our payment provider, Cashfree Payments. Cash on delivery is not offered. We never see or store your UPI PIN or bank login.",
          "An order is confirmed only when the payment provider confirms the payment. If money leaves your account but the order is not confirmed, it is refunded to the same account, usually within 5–7 business days.",
        ],
      },
      {
        heading: "Order acceptance and cancellation",
        blocks: [
          "Your order is accepted when we confirm it by email or on your order page. We may decline or cancel an order if a product is unavailable, the delivery PIN code is not serviceable, or we suspect fraud; in each case you receive a full refund.",
          "You can cancel an order until it is dispatched and receive a full refund. After dispatch, the Returns policy applies.",
        ],
      },
      { heading: "Delivery and returns", blocks: ["Delivery is covered by our Shipping policy, and returns and refunds by our Returns policy."] },
      {
        heading: "Liability",
        blocks: ["To the extent the law allows, our total liability for any order is limited to the amount you paid for it. Nothing in these terms limits your rights under the Consumer Protection Act, 2019, or any other law that cannot be excluded."],
      },
      {
        heading: "Law and disputes",
        blocks: ["These terms are governed by the laws of India. Courts in Hyderabad, Telangana, have jurisdiction, without affecting your right to approach a consumer commission or the National Consumer Helpline (1915)."],
      },
      { heading: "Changes", blocks: ["We may update these terms. The version shown when you place an order applies to that order."] },
      contactSection(operator),
    ],
  };
}

export function shippingDocument(operator: PolicyOperator): PolicyDocument {
  return {
    title: "Shipping",
    intro: `We deliver within Telangana. Delivery costs ${flatShipping} below ${freeShippingThreshold} and is free from ${freeShippingThreshold}.`,
    sections: [
      { heading: "Delivery area", blocks: ["We currently deliver only to PIN codes in Telangana. Enter your PIN code at checkout to confirm delivery before you pay. Orders for addresses outside Telangana cannot be accepted yet."] },
      { heading: "Delivery charges", blocks: [`Orders below ${freeShippingThreshold}: ${flatShipping}. Orders of ${freeShippingThreshold} or more: free. The charge is shown at checkout before you pay.`] },
      {
        heading: "Dispatch and delivery time",
        blocks: [
          `Orders are usually packed and handed to the courier within 2 business days of payment confirmation. Delivery takes ${deliveryRange} from order confirmation, depending on your PIN code. Check your PIN code on a product or the cart page to see its estimate.`,
          "Estimates are not guarantees: weather, holidays and courier delays can extend them. Business days exclude Sundays and public holidays.",
        ],
      },
      {
        heading: "How we ship",
        blocks: ["Orders travel by road with our courier partners, booked through Shiprocket. Perfume contains alcohol, so we do not send it by air. When your order is dispatched, your order page shows the courier, the tracking number and a tracking link."],
      },
      {
        heading: "Address and delivery attempts",
        blocks: [
          "Please give a complete address, including a nearby landmark, and a reachable phone number. The courier may call before delivery.",
          "If delivery fails after the courier's attempts and the parcel returns to us, we contact you. We can re-send it for a fresh delivery charge, or refund the product price; the original delivery charge is not refunded.",
        ],
      },
      {
        heading: "Damaged or missing parcels",
        blocks: ["Do not accept a parcel that is visibly opened or damaged. If your order arrives damaged, leaking or incomplete, tell us within 48 hours of delivery with photos, as the Returns policy explains."],
      },
      contactSection(operator, "Questions"),
    ],
  };
}

export function returnsDocument(operator: PolicyOperator): PolicyDocument {
  return {
    title: "Returns",
    intro: `Unopened products can be returned within ${returnWindowDays} days of delivery. Damaged or incorrect items are replaced or refunded.`,
    sections: [
      {
        heading: "Cancellations",
        blocks: ["You can cancel an order until it is dispatched by contacting us with your order number. Cancelled orders are refunded in full to the original payment method."],
      },
      {
        heading: "Returning an unopened product",
        blocks: [
          `You can ask to return a product within ${returnWindowDays} days of delivery if it is unopened, unused and still sealed in its original packaging. For hygiene and safety, opened or used perfume cannot be returned unless it is damaged or incorrect.`,
          "To start a return, sign in and open the delivered order, or email us with your order number. A request does not itself approve a return: we confirm it and tell you how to send the product back.",
          "For change-of-mind returns, you pay for return shipping, and the original delivery charge is not refunded.",
        ],
      },
      {
        heading: "Damaged, leaking or incorrect items",
        blocks: ["Tell us within 48 hours of delivery with photos of the product and packaging (an unboxing video helps). We will replace the item or refund it in full, including delivery, and arrange the pickup at our cost."],
      },
      {
        heading: "Refunds",
        blocks: [
          "Approved refunds go to the original payment method. We start the refund within 2 business days of receiving and checking a returned product, or of approving a damaged-item claim. Your bank usually credits it within 5–7 business days after that.",
          "Refund status appears in your order timeline.",
        ],
      },
      contactSection(operator, "Contact"),
    ],
  };
}

export function privacyDocument(operator: PolicyOperator): PolicyDocument {
  return {
    title: "Privacy",
    intro: "What personal data we collect, why, who we share it with, and the choices you have.",
    sections: [
      {
        heading: "Who is responsible",
        blocks: [`${operatorLine(operator)} We are responsible for your personal data under the Digital Personal Data Protection Act, 2023.`],
      },
      {
        heading: "What we collect",
        blocks: [{ list: [
          "Account details: your name and email address. If you sign in with Google, Google shares your name, email address and profile picture.",
          "Delivery details: names, phone numbers, addresses, landmarks and PIN codes you save or use for orders.",
          "Orders: the products, prices, payment status, shipping and tracking events, returns and refunds.",
          "Payments: the payment status and reference from our payment provider. We never receive or store your UPI PIN, bank login or card number.",
          "Messages you send us, such as support or wholesale enquiries.",
          "Technical data: IP address, browser and device details, and error reports, used to keep the site secure and working.",
        ] }],
      },
      {
        heading: "Why we use it",
        blocks: [{ list: [
          "To create and secure your account.",
          "To take payment for, pack, deliver and support your orders, including returns and refunds.",
          "To send you order, delivery and account emails.",
          "To prevent fraud and abuse, and to fix errors.",
          "To keep the records that accounting and tax law require.",
        ] }, "We do not sell your personal data and we do not use it for advertising."],
      },
      {
        heading: "Who we share it with",
        blocks: [{ list: [
          "Cashfree Payments, to process your payment and any refund.",
          "Shiprocket and its courier partners, who receive your name, phone number, email address, delivery address and the items ordered to deliver your order.",
          "Google, only if you choose to sign in with Google.",
          "Our email, hosting, security and error-monitoring providers, who process data only on our instructions.",
          "PostHog and Cloudflare Web Analytics, which count page visits for us without advertising or cross-site tracking.",
          "Authorities, when the law requires it.",
        ] }],
      },
      {
        heading: "Cookies",
        blocks: ["We use only the cookies the site needs to work: your sign-in session, your cart and security protections. Visit counting keeps its data in your browser only for the current tab session. We do not use advertising or cross-site tracking cookies."],
      },
      {
        heading: "How long we keep it",
        blocks: ["We keep your account and saved addresses until you delete your account. We keep order and payment records for as long as accounting and tax law requires, even after you delete your account. Error and security logs are kept for a short period and then deleted."],
      },
      {
        heading: "Your rights",
        blocks: [
          "You can ask to see a summary of your personal data, correct or update it, or erase it, and you can withdraw consent at any time. You can also nominate someone to exercise these rights if you die or become unable to.",
          `You can delete your account from your account page, or email ${operator.supportEmail}. If you are not satisfied with our response, you can complain to the Data Protection Board of India.`,
        ],
      },
      { heading: "Children", blocks: ["Our shop is for adults. We do not knowingly collect data from anyone under 18."] },
      { heading: "Security", blocks: ["We protect your data with encryption in transit, access controls and limited staff access. No system is perfectly secure; we will tell you and the authorities about a breach as the law requires."] },
      { heading: "Changes", blocks: ["We may update this notice. We will show the new date here and tell account holders about significant changes."] },
      contactSection(operator),
    ],
  };
}
