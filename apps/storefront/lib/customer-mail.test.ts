import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildOrderMessage, sendCommerceOrderEmail } from "./customer-mail";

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
    assert.match(String(message.html), /<a href="https:\/\/www\.delhivery\.com\/track\/package\/AWB-1">Track parcel<\/a>/);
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
