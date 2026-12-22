import nodemailer, { type SendMailOptions } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { resolveSmtp, type SmtpProblem } from "@perfume-aura/db/smtp-policy";
import {
  type AuthEnvironment,
  RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS,
  resolveAuthTrustedOrigins,
} from "./auth-policy";

const smtpProblems: Readonly<Record<SmtpProblem, string>> = {
  incomplete: "Password reset email is not configured",
  host: "SMTP_HOST is not an approved mail provider",
  port: "SMTP_PORT must be 465 or 587",
  secure: "SMTP_SECURE must be true for port 465 and false for port 587",
  from: "SMTP_FROM must be one @perfumeaura.com mailbox",
};

type MailEnvironment = AuthEnvironment & {
  [key: string]: string | undefined;
  SMTP_FROM?: string;
  SMTP_HOST?: string;
  SMTP_PASSWORD?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
  SMTP_USER?: string;
};

export type PasswordResetMail = {
  to: string;
  resetUrl: string;
};

type MailTransport = {
  sendMail(message: SendMailOptions): Promise<unknown>;
};

type MailTransportFactory = (
  options: SMTPTransport.Options,
) => MailTransport;

export class MailConfigurationError extends Error {
  constructor(message = "Password reset email is not configured") {
    super(message);
    this.name = "MailConfigurationError";
  }
}

export class MailDeliveryError extends Error {
  constructor() {
    super("Password reset email could not be delivered");
    this.name = "MailDeliveryError";
  }
}

export type ResolvedSmtpConfig = {
  from: string;
  transport: SMTPTransport.Options;
};

export function resolveSmtpConfig(
  environment: MailEnvironment = process.env,
): ResolvedSmtpConfig {
  const resolved = resolveSmtp({
    host: environment.SMTP_HOST,
    port: environment.SMTP_PORT,
    secure: environment.SMTP_SECURE,
    user: environment.SMTP_USER,
    password: environment.SMTP_PASSWORD,
    from: environment.SMTP_FROM,
  });
  if (!resolved.ok) throw new MailConfigurationError(smtpProblems[resolved.problem]);
  return { from: resolved.value.from, transport: resolved.value.options };
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );
}

function validatedResetUrl(
  value: string,
  environment: MailEnvironment,
): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MailDeliveryError();
  }

  if (!resolveAuthTrustedOrigins(environment).includes(url.origin)) {
    throw new MailDeliveryError();
  }

  return url;
}

export function buildPasswordResetMessage(
  mail: PasswordResetMail,
  from: string,
  environment: MailEnvironment = process.env,
): SendMailOptions {
  const resetUrl = validatedResetUrl(mail.resetUrl, environment).toString();
  const expiryMinutes = Math.floor(
    RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS / 60,
  );
  const escapedResetUrl = escapeHtml(resetUrl);

  return {
    from,
    to: mail.to,
    subject: "Reset your Perfume Aura Ops password",
    text: [
      "A password reset was requested for your Perfume Aura Ops account.",
      "",
      `Reset your password: ${resetUrl}`,
      "",
      `This link expires in ${expiryMinutes} minutes and can be used once.`,
      "If you did not request this, you can ignore this email.",
    ].join("\n"),
    html: [
      "<p>A password reset was requested for your Perfume Aura Ops account.</p>",
      `<p><a href="${escapedResetUrl}">Reset your password</a></p>`,
      `<p>This link expires in ${expiryMinutes} minutes and can be used once.</p>`,
      "<p>If you did not request this, you can ignore this email.</p>",
    ].join(""),
  };
}

/**
 * Send through the approved SMTP provider. Errors are deliberately
 * replaced with a stable message so credentials, provider responses, reset
 * tokens, and complete reset URLs cannot escape into application logs.
 */
export async function sendPasswordResetEmail(
  mail: PasswordResetMail,
  environment: MailEnvironment = process.env,
  createTransport: MailTransportFactory = (options) =>
    nodemailer.createTransport(options),
): Promise<void> {
  const config = resolveSmtpConfig(environment);
  const message = buildPasswordResetMessage(mail, config.from, environment);

  try {
    const transport = createTransport(config.transport);
    await transport.sendMail(message);
  } catch {
    throw new MailDeliveryError();
  }
}
