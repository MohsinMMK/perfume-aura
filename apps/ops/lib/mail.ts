import nodemailer, { type SendMailOptions } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { renderEmail } from "@perfume-aura/db/email-layout";
import { resolveSmtp, type SmtpProblem } from "@perfume-aura/db/smtp-policy";
import {
  type AuthEnvironment,
  RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS,
  resolveAuthTrustedOrigins,
} from "./auth-policy";
import { OWNER_SETUP_CODE_MINUTES } from "./owner-setup-policy";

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
  /** A new staff member choosing a first password, not someone who forgot one. */
  isInvite?: boolean;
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
  constructor(message = "Password reset email could not be delivered") {
    super(message);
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

const resetWords = {
  subject: "Reset your Perfume Aura Ops password",
  heading: "Choose a new password",
  reason: "A password reset was requested for your Perfume Aura Ops account.",
  action: "Reset your password",
  unexpected: "If you did not request this, you can ignore this email.",
};
const inviteWords = {
  subject: "You are invited to Perfume Aura Ops",
  heading: "Welcome to Perfume Aura Ops",
  reason: "The owner of Perfume Aura has given you an account in the shop's app.",
  action: "Choose your password",
  unexpected:
    "If it has expired, ask the owner to send a new one. If you do not know Perfume Aura, you can ignore this email.",
};

export function buildPasswordResetMessage(
  mail: PasswordResetMail,
  from: string,
  environment: MailEnvironment = process.env,
): SendMailOptions {
  const resetUrl = validatedResetUrl(mail.resetUrl, environment).toString();
  const expiryMinutes = Math.floor(
    RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS / 60,
  );
  const words = mail.isInvite ? inviteWords : resetWords;

  return {
    from,
    to: mail.to,
    subject: words.subject,
    ...renderEmail({
      audience: "team",
      preview: words.reason,
      heading: words.heading,
      paragraphs: [words.reason],
      actions: [{ label: words.action, url: resetUrl }],
      notes: [
        `This link expires in ${expiryMinutes} minutes and can be used once.`,
        words.unexpected,
      ],
    }),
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

export function buildOwnerSetupMessage(
  mail: { to: string; code: string },
  from: string,
): SendMailOptions {
  const reason = "Use this code to finish setting up the owner account of Perfume Aura Ops.";
  return {
    from,
    to: mail.to,
    // The code stays out of the subject: a locked phone shows that line.
    subject: "Your Perfume Aura Ops code",
    ...renderEmail({
      audience: "team",
      preview: reason,
      heading: "Confirm your email",
      paragraphs: [reason],
      code: mail.code,
      notes: [
        `This code works once and expires in ${OWNER_SETUP_CODE_MINUTES} minutes. Never share it.`,
        "If you did not ask for it, ignore this email: nothing changes without the code.",
      ],
    }),
  };
}

/**
 * Emails the owner-setup code. `next dev` without mail settings prints it in the
 * terminal instead; a production server never does.
 */
export async function sendOwnerSetupCode(
  mail: { to: string; code: string },
  environment: MailEnvironment = process.env,
  createTransport: MailTransportFactory = (options) =>
    nodemailer.createTransport(options),
  print: (line: string) => void = console.info,
): Promise<void> {
  if (environment.NODE_ENV === "development" && !environment.SMTP_HOST?.trim()) {
    print(`[local only] No mail settings, so no email was sent. Owner setup code: ${mail.code}`);
    return;
  }
  const config = resolveSmtpConfig(environment);
  const message = buildOwnerSetupMessage(mail, config.from);
  try {
    await createTransport(config.transport).sendMail(message);
  } catch {
    throw new MailDeliveryError("Owner setup code could not be delivered");
  }
}
