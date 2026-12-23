import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { GET } from "../app/api/internal/launch-readiness/route";
import { launchEnvironmentChecks } from "./launch-readiness";

const complete = {
  CASHFREE_ENV: "production",
  CASHFREE_CLIENT_ID: "id-value",
  CASHFREE_CLIENT_SECRET: "secret-value",
  CASHFREE_PAYMENT_TTL_MINUTES: "20",
  STOREFRONT_PAYMENT_FINALIZER_DATABASE_URL: "postgresql://finalizer.invalid/x",
  CUSTOMER_SMTP_HOST: "smtp.resend.com",
  CUSTOMER_SMTP_PORT: "465",
  CUSTOMER_SMTP_SECURE: "true",
  CUSTOMER_SMTP_USER: "resend",
  CUSTOMER_SMTP_PASSWORD: "mail-value",
  CUSTOMER_SMTP_FROM: "orders@perfumeaura.com",
  CUSTOMER_AUTH_SECRET: "a".repeat(32),
  STOREFRONT_INQUIRY_RATE_LIMIT_SECRET: "r".repeat(32),
  STOREFRONT_INQUIRY_TRUSTED_IP_HEADER: "x-real-ip",
  STOREFRONT_POLICIES_PUBLISHED: "true",
  STOREFRONT_OPERATOR_LEGAL_NAME: "Example Operator",
};
const missing = (environment: Record<string, string | undefined>) =>
  launchEnvironmentChecks(environment).flatMap((item) => item.missing);

describe("launch readiness settings", () => {
  const secret = process.env.STOREFRONT_MAINTENANCE_SECRET;
  afterEach(() => {
    if (secret === undefined) delete process.env.STOREFRONT_MAINTENANCE_SECRET;
    else process.env.STOREFRONT_MAINTENANCE_SECRET = secret;
  });

  it("accepts a complete setup and names each missing setting", () => {
    assert.deepEqual(missing(complete), []);
    for (const name of Object.keys(complete)) {
      const found = missing({ ...complete, [name]: undefined });
      assert.ok(found.some((line) => line.includes(name)), `${name} must be reported`);
    }
  });

  it("refuses the sandbox and never repeats a value", () => {
    assert.deepEqual(missing({ ...complete, CASHFREE_ENV: "sandbox" }), ["CASHFREE_ENV must be production"]);
    const report = JSON.stringify(launchEnvironmentChecks({ ...complete, CUSTOMER_SMTP_FROM: "wrong@example.invalid", CUSTOMER_AUTH_SECRET: "short-value" }));
    for (const value of ["id-value", "secret-value", "mail-value", "wrong@example.invalid", "short-value"]) {
      assert.equal(report.includes(value), false, value);
    }
  });

  it("answers nobody without the maintenance secret", async () => {
    process.env.STOREFRONT_MAINTENANCE_SECRET = "m".repeat(32);
    const response = await GET(new Request("http://localhost/api/internal/launch-readiness", { headers: { authorization: "Bearer wrong" } }));
    assert.equal(response.status, 401);
  });
});
