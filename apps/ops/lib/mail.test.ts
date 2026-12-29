import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPasswordResetMessage,
  MailConfigurationError,
  MailDeliveryError,
  resolveSmtpConfig,
  sendOwnerSetupCode,
  sendPasswordResetEmail,
} from "./mail";

const sslEnvironment = {
  NODE_ENV: "production",
  SMTP_HOST: "smtp.hostinger.com",
  SMTP_PORT: "465",
  SMTP_SECURE: "true",
  SMTP_USER: "ops@perfumeaura.com",
  SMTP_PASSWORD: "not-a-real-secret",
  SMTP_FROM: "Perfume Aura Ops <ops@perfumeaura.com>",
};

describe("Ops SMTP configuration", () => {
  it("uses implicit TLS on port 465", () => {
    const config = resolveSmtpConfig(sslEnvironment);
    assert.equal(config.transport.host, "smtp.hostinger.com");
    assert.equal(config.transport.port, 465);
    assert.equal(config.transport.secure, true);
    assert.equal(config.transport.requireTLS, false);
    assert.equal(config.transport.tls?.rejectUnauthorized, true);
    assert.equal(config.transport.logger, false);
    assert.equal(config.transport.debug, false);
  });

  it("permits only explicit STARTTLS settings and approved providers", () => {
    const config = resolveSmtpConfig({
      ...sslEnvironment,
      SMTP_PORT: "587",
      SMTP_SECURE: "false",
    });
    assert.equal(config.transport.secure, false);
    assert.equal(config.transport.requireTLS, true);

    assert.throws(
      () =>
        resolveSmtpConfig({
          ...sslEnvironment,
          SMTP_PORT: "587",
          SMTP_SECURE: "true",
        }),
      MailConfigurationError,
    );
    assert.throws(
      () =>
        resolveSmtpConfig({
          ...sslEnvironment,
          SMTP_HOST: "smtp.example.com",
        }),
      MailConfigurationError,
    );
  });
});

describe("password-reset email boundary", () => {
  it("creates text plus escaped minimal HTML for an approved reset URL", () => {
    const message = buildPasswordResetMessage(
      {
        to: "owner@example.com",
        resetUrl:
          "https://app.perfumeaura.com/reset-password?token=a%26b",
      },
      sslEnvironment.SMTP_FROM,
      sslEnvironment,
    );

    assert.match(String(message.text), /expires in 30 minutes/);
    assert.match(String(message.html), /a%26b/);
    assert.doesNotMatch(String(message.html), /<script/i);
  });

  it("invites new staff instead of telling them they asked for a reset", () => {
    const message = buildPasswordResetMessage(
      {
        to: "staff@example.com",
        resetUrl: "https://app.perfumeaura.com/reset-password?token=abc",
        isInvite: true,
      },
      sslEnvironment.SMTP_FROM,
      sslEnvironment,
    );
    const words = `${message.subject} ${message.text} ${message.html}`;
    assert.match(String(message.subject), /invited/);
    assert.match(words, /Choose your password/);
    assert.match(words, /reset-password\?token=abc/);
    assert.doesNotMatch(words, /reset was requested|Reset your/);
  });

  it("rejects reset URLs outside the explicit auth origins", () => {
    assert.throws(
      () =>
        buildPasswordResetMessage(
          {
            to: "owner@example.com",
            resetUrl: "https://evil.example/reset-password?token=secret",
          },
          sslEnvironment.SMTP_FROM,
          sslEnvironment,
        ),
      MailDeliveryError,
    );
  });

  it("keeps production and development reset origins separate", () => {
    assert.throws(
      () =>
        buildPasswordResetMessage(
          {
            to: "owner@example.com",
            resetUrl: "http://localhost:3000/reset-password?token=secret",
          },
          sslEnvironment.SMTP_FROM,
          sslEnvironment,
        ),
      MailDeliveryError,
    );

    assert.throws(
      () =>
        buildPasswordResetMessage(
          {
            to: "owner@example.com",
            resetUrl:
              "https://app.perfumeaura.com/reset-password?token=secret",
          },
          sslEnvironment.SMTP_FROM,
          { ...sslEnvironment, NODE_ENV: "test" },
        ),
      MailDeliveryError,
    );

    assert.doesNotThrow(() =>
      buildPasswordResetMessage(
        {
          to: "owner@example.com",
          resetUrl: "http://127.0.0.1:3000/reset-password?token=local",
        },
        sslEnvironment.SMTP_FROM,
        { ...sslEnvironment, NODE_ENV: "test" },
      ),
    );
  });

  it("redacts provider failures and never includes reset tokens", async () => {
    const token = "top-secret-reset-token";
    await assert.rejects(
      () =>
        sendPasswordResetEmail(
          {
            to: "owner@example.com",
            resetUrl: `https://app.perfumeaura.com/reset-password?token=${token}`,
          },
          sslEnvironment,
          () => ({
            sendMail: async () => {
              throw new Error(`provider failed for ${token}`);
            },
          }),
        ),
      (error: unknown) => {
        assert.ok(error instanceof MailDeliveryError);
        assert.doesNotMatch(error.message, new RegExp(token));
        return true;
      },
    );
  });
});

describe("owner setup code email", () => {
  const mail = { to: "owner@example.com", code: "048213" };

  it("sends the code in the body only", async () => {
    const messages: Array<Record<string, unknown>> = [];
    await sendOwnerSetupCode(
      mail,
      sslEnvironment,
      () => ({ sendMail: async (message: Record<string, unknown>) => void messages.push(message) }) as never,
      () => assert.fail("a configured server must not print the code"),
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0]!.to, mail.to);
    assert.match(String(messages[0]!.text), /048213/);
    assert.match(String(messages[0]!.html), /048213/);
    assert.match(String(messages[0]!.text), /expires in 10 minutes/);
    assert.doesNotMatch(String(messages[0]!.subject), /048213/);
  });

  it("prints the code only on a local dev server without mail settings", async () => {
    const lines: string[] = [];
    const print = (line: string) => void lines.push(line);
    const noTransport = () => assert.fail("nothing to send with");
    await sendOwnerSetupCode(mail, { NODE_ENV: "development" }, noTransport, print);
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /048213/);

    await assert.rejects(
      sendOwnerSetupCode(mail, { NODE_ENV: "production" }, noTransport, print),
      MailConfigurationError,
    );
    assert.equal(lines.length, 1);
  });

  it("hides the provider's own words when delivery fails", async () => {
    await assert.rejects(
      sendOwnerSetupCode(mail, sslEnvironment, () => ({
        sendMail: async () => { throw new Error("secret provider detail"); },
      }) as never),
      (error: unknown) => error instanceof MailDeliveryError && !/secret/.test(error.message),
    );
  });
});
