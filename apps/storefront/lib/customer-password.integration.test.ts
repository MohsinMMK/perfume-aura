/** Emailed verification and password links, end to end, against a guarded disposable loopback PostgreSQL database. */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import nodemailer from "nodemailer";
import { db, eq, like, storefrontRateLimit, storefrontUser } from "@perfume-aura/db";

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

const origin = "http://localhost:3000";
const authPath = "/api/customer-auth";
const email = `password-${randomUUID()}@example.test`;
const passwords = [0, 1, 2].map(() => randomBytes(12).toString("hex"));
const originalEnvironment = { ...process.env };
const sentMail: string[] = [];
let customerAuth: { handler: (request: Request) => Promise<Response> };

function call(path: string, body?: unknown, cookie?: string): Promise<Response> {
  return customerAuth.handler(new Request(path.startsWith("http") ? path : `${origin}${authPath}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }));
}

function lastEmailedLink(): string {
  const link = /https?:\/\/[^\s"<]+/u.exec(sentMail.at(-1) ?? "")?.[0];
  assert.ok(link);
  return link;
}

const signIn = (password: string) => call("/sign-in/email", { email, password });
const cookieOf = (response: Response) =>
  response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
const signedIn = async (cookie: string) => Boolean(await (await call("/get-session", undefined, cookie)).json());

describe("customer verification and password links", () => {
  before(async () => {
    Object.assign(process.env, {
      CUSTOMER_AUTH_URL: origin,
      STOREFRONT_URL: origin,
      CUSTOMER_AUTH_SECRET: randomBytes(32).toString("base64"),
      CUSTOMER_SMTP_HOST: "smtp.hostinger.com",
      CUSTOMER_SMTP_PORT: "465",
      CUSTOMER_SMTP_SECURE: "true",
      CUSTOMER_SMTP_USER: "test-sender@example.test",
      CUSTOMER_SMTP_PASSWORD: randomBytes(16).toString("hex"),
      CUSTOMER_SMTP_FROM: "Perfume Aura <test-sender@example.test>",
    });
    mock.method(nodemailer, "createTransport", () => ({
      sendMail: async (message: { text?: string }) => {
        sentMail.push(message.text ?? "");
        return {};
      },
    }));
    const { createCustomerAuth } = await import("./customer-auth");
    customerAuth = createCustomerAuth();
  });

  // Without a trusted client IP every request shares one bucket per path.
  const clearRateLimits = () => db.delete(storefrontRateLimit).where(like(storefrontRateLimit.key, "no-trusted-ip|%"));
  beforeEach(clearRateLimits);

  after(async () => {
    mock.restoreAll();
    process.env = originalEnvironment;
    await clearRateLimits();
    await db.delete(storefrontUser).where(eq(storefrontUser.email, email));
  });

  it("brings a verified customer back to sign-in, and reports a dead link there", async () => {
    const created = await call("/sign-up/email", {
      email, password: passwords[0], name: "Password Test", callbackURL: "/checkout",
    });
    assert.equal(created.status, 200);
    const link = lastEmailedLink();
    const broken = new URL(link);
    broken.searchParams.set("token", "not-a-token");
    const refused = new URL((await call(broken.toString())).headers.get("location") ?? "", origin);
    assert.equal(refused.pathname, "/account/sign-in");
    assert.equal(refused.searchParams.get("verification"), "done");
    assert.equal(refused.searchParams.get("callbackURL"), "/checkout");
    assert.equal(refused.searchParams.get("error"), "INVALID_TOKEN");
    assert.equal((await signIn(passwords[0]!)).status, 403);

    const verified = new URL((await call(link)).headers.get("location") ?? "", origin);
    assert.equal(verified.pathname + verified.search, "/account/sign-in?verification=done&callbackURL=%2Fcheckout");
    assert.equal((await signIn(passwords[0]!)).status, 200);
  });

  it("sets a new password once from the emailed link and ends every session", async () => {
    const session = cookieOf(await signIn(passwords[0]!));
    assert.equal(await signedIn(session), true);
    assert.equal((await call("/request-password-reset", {
      email, redirectTo: `${origin}/account/recover`,
    })).status, 200);
    const landing = new URL((await call(lastEmailedLink())).headers.get("location") ?? "", origin);
    assert.equal(landing.pathname, "/account/recover");
    const token = landing.searchParams.get("token");
    assert.ok(token);

    assert.equal((await call("/reset-password", { newPassword: "too-short", token })).status, 400);
    assert.equal((await call("/reset-password", { newPassword: passwords[1], token })).status, 200);
    const again = await call("/reset-password", { newPassword: passwords[2], token });
    assert.equal(again.status, 400);
    assert.equal((await again.json() as { code?: string }).code, "INVALID_TOKEN");
    assert.equal(await signedIn(session), false);
    assert.equal((await signIn(passwords[0]!)).status, 401);
    assert.equal((await signIn(passwords[1]!)).status, 200);
  });

  it("changes the password from Settings only with the current one", async () => {
    const [here, elsewhere] = [cookieOf(await signIn(passwords[1]!)), cookieOf(await signIn(passwords[1]!))];
    const change = (currentPassword: string) => call("/change-password", {
      currentPassword, newPassword: passwords[2], revokeOtherSessions: true,
    }, here);
    const refused = await change(passwords[0]!);
    assert.equal(refused.status, 400);
    assert.equal((await refused.json() as { code?: string }).code, "INVALID_PASSWORD");
    assert.equal(await signedIn(elsewhere), true);

    const changed = await change(passwords[1]!);
    assert.equal(changed.status, 200);
    assert.equal(await signedIn(elsewhere), false);
    assert.equal(await signedIn(cookieOf(changed)), true, "this browser stays signed in");
    assert.equal((await signIn(passwords[2]!)).status, 200);
  });
});
