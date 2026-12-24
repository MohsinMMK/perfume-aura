import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCustomerAuthMessage,
  buildCustomerSignInCodeMessage,
  buildOrderMessage,
  sendCommerceOrderEmail,
} from "./customer-mail";

const environment = { NODE_ENV: "production", CUSTOMER_AUTH_URL: "https://perfumeaura.com" };
const mail = {
  to: "buyer@example.com",
  kind: "order_shipped",
  orderNumber: "PA-1",
  orderUrl: "https://perfumeaura.com/account/orders/PA-1",
} as const;

describe("customer order emails", () => {
  it("sends the courier, a tracking link and a support reply address", () => {
    const message = buildOrderMessage({
      ...mail,
      details: ["Delhivery · Tracking AWB-1", ""],
      trackingUrl: "https://www.delhivery.com/track/package/AWB-1",
    }, "Perfume Aura <orders@perfumeaura.com>", environment);
    assert.equal(message.replyTo, "support@perfumeaura.com");
    assert.match(String(message.text), /Delhivery · Tracking AWB-1\n\nTrack parcel: https:\/\/www\.delhivery\.com/);
    assert.match(String(message.html), /<a href="https:\/\/www\.delhivery\.com\/track\/package\/AWB-1"[^>]*>Track parcel<\/a>/);
  });

  it("escapes text that staff or the catalog supplied", () => {
    const message = buildOrderMessage(
      { ...mail, kind: "return_approved", details: ["Send to <b>us</b>\nMark it \"return\""] },
      "orders@perfumeaura.com",
      environment,
    );
    assert.match(String(message.html), /Send to &lt;b&gt;us&lt;\/b&gt;<br>Mark it &quot;return&quot;/);
  });

  it("refuses a link to another site and an unapproved provider", async () => {
    assert.throws(
      () => buildOrderMessage({ ...mail, orderUrl: "https://evil.example/x" }, "orders@perfumeaura.com", environment),
      /untrusted origin/,
    );
    await assert.rejects(
      sendCommerceOrderEmail(mail, {
        ...environment,
        CUSTOMER_SMTP_HOST: "smtp.example.com",
        CUSTOMER_SMTP_PORT: "465",
        CUSTOMER_SMTP_SECURE: "true",
        CUSTOMER_SMTP_USER: "user",
        CUSTOMER_SMTP_PASSWORD: "not-a-real-secret",
        CUSTOMER_SMTP_FROM: "orders@perfumeaura.com",
      }),
      /not an approved mail provider/,
    );
  });
});

describe("customer account emails", () => {
  it("shows the sign-in code in the message but not in the subject", () => {
    const message = buildCustomerSignInCodeMessage({ to: "buyer@example.com", code: "048213" }, "orders@perfumeaura.com");
    assert.doesNotMatch(String(message.subject), /048213/);
    assert.match(String(message.text), /Your code: 048213/);
    assert.match(String(message.html), />048213<\/p>/);
    assert.match(String(message.text), /works for 10 minutes/);
    assert.equal(message.replyTo, "support@perfumeaura.com");
  });

  it("carries the link as a button and as text, and refuses another site", () => {
    const actionUrl = "https://perfumeaura.com/account/recover?token=a&next=b";
    const message = buildCustomerAuthMessage(
      { to: "buyer@example.com", actionUrl, purpose: "reset" },
      "orders@perfumeaura.com",
      environment,
    );
    assert.ok(String(message.text).includes(`Reset password: ${actionUrl}`));
    assert.match(String(message.html), /<a href="https:\/\/perfumeaura\.com\/account\/recover\?token=a&amp;next=b"/);
    assert.throws(
      () => buildCustomerAuthMessage(
        { to: "buyer@example.com", actionUrl: "https://evil.example/x", purpose: "verify" },
        "orders@perfumeaura.com",
        environment,
      ),
      /untrusted origin/,
    );
  });
});
