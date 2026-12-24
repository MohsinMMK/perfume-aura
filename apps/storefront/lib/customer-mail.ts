import nodemailer, { type SendMailOptions } from "nodemailer";
import { renderEmail } from "@perfume-aura/db/email-layout";
import { resolveSmtp, type ResolvedSmtp, type SmtpProblem } from "@perfume-aura/db/smtp-policy";
import { resolveCustomerAuthTrustedOrigins } from "./customer-auth-policy";
import { customerSignInCodeMinutes } from "./customer-sign-in-code";

/** Customers who reply reach support, whichever mailbox sends. */
const SUPPORT_EMAIL = "support@perfumeaura.com";

export type CustomerMailEnvironment = Record<string, string | undefined> & {
  CUSTOMER_INQUIRY_NOTIFICATION_TO?: string;
  CUSTOMER_SMTP_FROM?: string;
  CUSTOMER_SMTP_HOST?: string;
  CUSTOMER_SMTP_PASSWORD?: string;
  CUSTOMER_SMTP_PORT?: string;
  CUSTOMER_SMTP_SECURE?: string;
  CUSTOMER_SMTP_USER?: string;
};

function notificationRecipient(environment: CustomerMailEnvironment): string {
  const recipient = environment.CUSTOMER_INQUIRY_NOTIFICATION_TO?.trim();
  if (
    !recipient ||
    recipient.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
  ) {
    throw new Error("Inquiry notification recipient is not configured");
  }
  return recipient;
}

function verifiedActionUrl(
  value: string,
  environment: CustomerMailEnvironment,
): URL {
  const url = new URL(value);
  if (!resolveCustomerAuthTrustedOrigins(environment).includes(url.origin)) {
    throw new Error("Customer authentication email URL has an untrusted origin");
  }
  return url;
}

const smtpProblems: Readonly<Record<SmtpProblem, string>> = {
  incomplete: "Customer email is not configured",
  host: "CUSTOMER_SMTP_HOST is not an approved mail provider",
  port: "CUSTOMER_SMTP_PORT must be 465 or 587",
  secure: "CUSTOMER_SMTP_SECURE must be true for port 465 and false for port 587",
  from: "CUSTOMER_SMTP_FROM must be one @perfumeaura.com mailbox",
};

function resolveTransport(environment: CustomerMailEnvironment): ResolvedSmtp {
  const resolved = resolveSmtp({
    host: environment.CUSTOMER_SMTP_HOST,
    port: environment.CUSTOMER_SMTP_PORT,
    secure: environment.CUSTOMER_SMTP_SECURE,
    user: environment.CUSTOMER_SMTP_USER,
    password: environment.CUSTOMER_SMTP_PASSWORD,
    from: environment.CUSTOMER_SMTP_FROM,
  });
  if (!resolved.ok) throw new Error(smtpProblems[resolved.problem]);
  return resolved.value;
}

const notYou = "If you did not ask for this, you can ignore this email.";
const authMailWords = {
  verify: {
    subject: "Verify your Perfume Aura email",
    preview: "One tap and your account is ready.",
    heading: "Verify your email",
    paragraph: "Thank you for creating a Perfume Aura account. Verify this email address to start using it.",
    action: "Verify email",
    notes: ["The link works for one hour.", notYou],
  },
  reset: {
    subject: "Reset your Perfume Aura password",
    preview: "Choose a new password for your account.",
    heading: "Choose a new password",
    paragraph: "Use this link to set a new password for your Perfume Aura account.",
    action: "Reset password",
    notes: ["The link works once, for one hour.", "If you did not ask for this, ignore this email. Your password stays the same."],
  },
  delete: {
    subject: "Confirm Perfume Aura account deletion",
    preview: "Your account stays open until you confirm.",
    heading: "Delete your account?",
    paragraph: "You asked us to delete your Perfume Aura account. This cannot be undone. We keep order records where the law requires it.",
    action: "Confirm deletion",
    notes: ["The link works once, for one hour.", "If you did not ask for this, ignore this email. Your account stays open."],
  },
} as const;

export function buildCustomerAuthMessage(
  input: Readonly<{
    to: string;
    actionUrl: string;
    purpose: keyof typeof authMailWords;
  }>,
  from: string,
  environment: CustomerMailEnvironment = process.env,
): SendMailOptions {
  const actionUrl = verifiedActionUrl(input.actionUrl, environment).toString();
  const words = authMailWords[input.purpose];
  return {
    from,
    to: input.to,
    replyTo: SUPPORT_EMAIL,
    subject: words.subject,
    ...renderEmail({
      audience: "customer",
      preview: words.preview,
      heading: words.heading,
      paragraphs: [words.paragraph],
      actions: [{ label: words.action, url: actionUrl }],
      notes: words.notes,
    }),
  };
}

/** The code stays out of the subject, which mail providers log and phones show when locked. */
export function buildCustomerSignInCodeMessage(
  input: Readonly<{ to: string; code: string }>,
  from: string,
): SendMailOptions {
  return {
    from,
    to: input.to,
    replyTo: SUPPORT_EMAIL,
    subject: "Your Perfume Aura sign-in code",
    ...renderEmail({
      audience: "customer",
      preview: `Use it within ${customerSignInCodeMinutes} minutes.`,
      heading: "Your sign-in code",
      paragraphs: ["Enter this code on perfumeaura.com to sign in."],
      code: input.code,
      notes: [
        `The code works for ${customerSignInCodeMinutes} minutes. Do not share it. We never ask for it by phone or WhatsApp.`,
        notYou,
      ],
    }),
  };
}

async function deliverCustomerAuthMessage(
  build: (from: string) => SendMailOptions,
  environment: CustomerMailEnvironment,
): Promise<void> {
  const transport = resolveTransport(environment);
  const message = build(transport.from);
  try {
    await nodemailer.createTransport(transport.options).sendMail(message);
  } catch {
    throw new Error("Customer authentication email could not be delivered");
  }
}

export function sendCustomerAuthEmail(
  input: Parameters<typeof buildCustomerAuthMessage>[0],
  environment: CustomerMailEnvironment = process.env,
): Promise<void> {
  return deliverCustomerAuthMessage((from) => buildCustomerAuthMessage(input, from, environment), environment);
}

export function sendCustomerSignInCode(
  input: Readonly<{ to: string; code: string }>,
  environment: CustomerMailEnvironment = process.env,
): Promise<void> {
  return deliverCustomerAuthMessage((from) => buildCustomerSignInCodeMessage(input, from), environment);
}

const orderMailLabels = {
  order_confirmed: ["Your Perfume Aura order is confirmed", "Payment confirmed. We are preparing your order."],
  order_shipped: ["Your Perfume Aura order has shipped", "Your order is on its way."],
  order_out_for_delivery: ["Your Perfume Aura order is out for delivery", "The courier is delivering your order today. Please keep your phone reachable."],
  order_delivery_failed: ["We could not deliver your Perfume Aura order", "The courier tried to deliver your order and could not. They usually try again. Please keep your phone reachable, and reply to this email if your address or phone number needs correcting."],
  order_returning: ["Your Perfume Aura order is coming back to us", "The courier could not deliver your order, so the parcel is returning to us. We will contact you about sending it again or refunding it."],
  order_delivered: ["Your Perfume Aura order was delivered", "Your order has been marked delivered."],
  order_cancelled: ["Your Perfume Aura order was cancelled", "Your order was cancelled. Contact support if you need help."],
  payment_not_completed: ["Your Perfume Aura payment was not completed", "We did not receive a payment for this order, so it is closed and nothing will be sent. You can order again whenever you like. If money left your account, contact support@perfumeaura.com with this order number."],
  late_payment_received: ["We received your Perfume Aura payment late", "Your payment reached us after this order had closed, so nothing will be sent. We will refund the full amount to the account you paid from. You do not need to do anything."],
  refund_succeeded: ["Your Perfume Aura refund is complete", "Cashfree has confirmed your refund."],
  refund_processing: ["Your Perfume Aura refund is processing", "Your refund request was accepted and is being processed."],
  refund_failed: ["Your Perfume Aura refund needs attention", "The refund could not be completed. Our support team can help."],
  return_requested: ["We received your Perfume Aura return request", "We will check your request and email you the answer. Please do not send anything back yet."],
  return_approved: ["Your Perfume Aura return is approved", "We approved your return."],
  return_received: ["We received your Perfume Aura return", "Your returned parcel reached us. We check it before starting any refund that is due."],
  return_rejected: ["About your Perfume Aura return request", "We could not approve your return request."],
  return_cancelled: ["Your Perfume Aura return was cancelled", "This return request is closed."],
} as const;

export type OrderMailKind = keyof typeof orderMailLabels;

export type OrderMail = Readonly<{
  to: string;
  kind: OrderMailKind;
  orderNumber: string;
  orderUrl: string;
  /** Extra lines, such as the items or the courier; plain text. */
  details?: readonly string[];
  /** Already checked by `safeCustomerTrackingUrl`. */
  trackingUrl?: string | null;
}>;

export function buildOrderMessage(
  input: OrderMail,
  from: string,
  environment: CustomerMailEnvironment = process.env,
): SendMailOptions {
  const orderUrl = verifiedActionUrl(input.orderUrl, environment).toString();
  const [subject, summary] = orderMailLabels[input.kind];
  return {
    from,
    to: input.to,
    replyTo: SUPPORT_EMAIL,
    subject,
    ...renderEmail({
      audience: "customer",
      preview: `Order ${input.orderNumber}`,
      heading: subject,
      paragraphs: [summary],
      facts: [{ label: "Order", value: input.orderNumber }],
      lines: input.details,
      actions: [
        ...(input.trackingUrl ? [{ label: "Track parcel", url: input.trackingUrl }] : []),
        { label: "View order", url: orderUrl },
      ],
    }),
  };
}

export async function sendCommerceOrderEmail(
  input: OrderMail,
  environment: CustomerMailEnvironment = process.env,
): Promise<void> {
  const transport = resolveTransport(environment);
  const message = buildOrderMessage(input, transport.from, environment);
  try {
    await nodemailer.createTransport(transport.options).sendMail(message);
  } catch {
    throw new Error("Customer order email could not be delivered");
  }
}

/** Tells support that a customer asked for a return; no customer details. */
const staffAlerts = {
  staff_return_requested: {
    subject: "Return request for order",
    heading: "New return request",
    summary: "A customer asked to return this order. Check the request in Ops and answer it.",
    action: "Review the return",
    url: () => "https://app.perfumeaura.com/commerce/support",
  },
  staff_late_payment: {
    subject: "Refund needed for order",
    heading: "Refund this customer",
    summary: "This order was already closed when its payment arrived. Nothing will be sent, so refund the customer in Ops.",
    action: "Open the order",
    url: (orderNumber: string) => `https://app.perfumeaura.com/commerce/orders/${encodeURIComponent(orderNumber)}`,
  },
} as const;

/** Order messages that go to support instead of the customer. */
export type StaffAlertKind = keyof typeof staffAlerts;

export function isStaffAlertKind(value: string): value is StaffAlertKind {
  return Object.hasOwn(staffAlerts, value);
}

export async function sendStaffOrderAlert(
  input: Readonly<{ kind: StaffAlertKind; orderNumber: string }>,
  environment: CustomerMailEnvironment = process.env,
): Promise<void> {
  const transport = resolveTransport(environment);
  const recipient = notificationRecipient(environment);
  const alert = staffAlerts[input.kind];
  try {
    await nodemailer.createTransport(transport.options).sendMail({
      from: transport.from,
      to: recipient,
      subject: `${alert.subject} ${input.orderNumber}`,
      ...renderEmail({
        audience: "team",
        preview: `Order ${input.orderNumber}`,
        heading: alert.heading,
        paragraphs: [alert.summary],
        facts: [{ label: "Order", value: input.orderNumber }],
        actions: [{ label: alert.action, url: alert.url(input.orderNumber) }],
      }),
    });
  } catch {
    throw new Error("Staff order alert could not be delivered");
  }
}

export async function sendInquiryNotification(
  input: Readonly<{
    businessName: string | null;
    email: string;
    kind: "contact" | "wholesale";
    message: string;
    name: string;
  }>,
  environment: CustomerMailEnvironment = process.env,
): Promise<void> {
  const transport = resolveTransport(environment);
  const recipient = notificationRecipient(environment);
  const kindLabel = input.kind === "wholesale" ? "Wholesale" : "Contact";
  try {
    await nodemailer.createTransport(transport.options).sendMail({
      from: transport.from,
      to: recipient,
      replyTo: input.email,
      subject: `Perfume Aura ${kindLabel.toLowerCase()} inquiry`,
      ...renderEmail({
        audience: "team",
        preview: `From ${input.name}`,
        heading: `${kindLabel} inquiry received`,
        paragraphs: [input.message],
        facts: [
          { label: "Name", value: input.name },
          { label: "Email", value: input.email },
          ...(input.businessName ? [{ label: "Business", value: input.businessName }] : []),
        ],
        notes: ["Reply to this email to answer the customer."],
      }),
    });
  } catch {
    throw new Error("Inquiry notification could not be delivered");
  }
}
