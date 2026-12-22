import nodemailer, { type SendMailOptions } from "nodemailer";
import { resolveSmtp, type ResolvedSmtp, type SmtpProblem } from "@perfume-aura/db/smtp-policy";
import { resolveCustomerAuthTrustedOrigins } from "./customer-auth-policy";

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

function escaped(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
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

export async function sendCustomerAuthEmail(
  input: Readonly<{
    to: string;
    actionUrl: string;
    purpose: "verify" | "reset" | "delete";
  }>,
  environment: CustomerMailEnvironment = process.env,
): Promise<void> {
  const actionUrl = verifiedActionUrl(input.actionUrl, environment).toString();
  const transport = resolveTransport(environment);
  const labels = {
    verify: ["Verify your Perfume Aura email", "Verify email"],
    reset: ["Reset your Perfume Aura password", "Reset password"],
    delete: ["Confirm Perfume Aura account deletion", "Confirm deletion"],
  } as const;
  const [subject, actionLabel] = labels[input.purpose];
  const message: SendMailOptions = {
    from: transport.from,
    to: input.to,
    replyTo: SUPPORT_EMAIL,
    subject,
    text: `${actionLabel}: ${actionUrl}\n\nIf you did not request this, ignore this email.`,
    html: `<p><a href="${escaped(actionUrl)}">${actionLabel}</a></p><p>If you did not request this, ignore this email.</p>`,
  };
  try {
    await nodemailer.createTransport(transport.options).sendMail(message);
  } catch {
    throw new Error("Customer authentication email could not be delivered");
  }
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
  const details = (input.details ?? []).map((line) => line.trim()).filter(Boolean);
  const trackingUrl = input.trackingUrl;
  return {
    from,
    to: input.to,
    replyTo: SUPPORT_EMAIL,
    subject,
    text: [
      summary,
      `Order: ${input.orderNumber}`,
      details.join("\n"),
      trackingUrl ? `Track parcel: ${trackingUrl}` : "",
      `View order: ${orderUrl}`,
    ].filter(Boolean).join("\n\n"),
    html: [
      `<p>${escaped(summary)}</p>`,
      `<p>Order: ${escaped(input.orderNumber)}</p>`,
      details.length > 0 ? `<p>${details.map((line) => escaped(line).replace(/\n/g, "<br>")).join("<br>")}</p>` : "",
      trackingUrl ? `<p><a href="${escaped(trackingUrl)}">Track parcel</a></p>` : "",
      `<p><a href="${escaped(orderUrl)}">View order</a></p>`,
    ].join(""),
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
    text: (orderNumber: string) => `Order ${orderNumber} has a new return request. Review it in Ops: https://app.perfumeaura.com/commerce/support`,
  },
  staff_late_payment: {
    subject: "Refund needed for order",
    text: (orderNumber: string) => `Order ${orderNumber} was already closed when its payment arrived. Nothing will be sent, so refund the customer in Ops: https://app.perfumeaura.com/commerce/orders/${encodeURIComponent(orderNumber)}`,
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
  const text = alert.text(input.orderNumber);
  try {
    await nodemailer.createTransport(transport.options).sendMail({
      from: transport.from,
      to: recipient,
      subject: `${alert.subject} ${input.orderNumber}`,
      text,
      html: `<p>${escaped(text)}</p>`,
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
  const lines = [
    `${kindLabel} inquiry received`,
    `Name: ${input.name}`,
    `Email: ${input.email}`,
    input.businessName ? `Business: ${input.businessName}` : null,
    "",
    input.message,
  ].filter((line): line is string => line !== null);
  try {
    await nodemailer.createTransport(transport.options).sendMail({
      from: transport.from,
      to: recipient,
      replyTo: input.email,
      subject: `Perfume Aura ${kindLabel.toLowerCase()} inquiry`,
      text: lines.join("\n"),
      html: lines.map((line) => line ? `<p>${escaped(line)}</p>` : "<br>").join(""),
    });
  } catch {
    throw new Error("Inquiry notification could not be delivered");
  }
}
