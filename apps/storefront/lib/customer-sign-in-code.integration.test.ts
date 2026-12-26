import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { hashPassword } from "better-auth/crypto";
import nodemailer from "nodemailer";
import {
  db,
  eq,
  inArray,
  like,
  or,
  pool,
  storefrontAccount,
  storefrontRateLimit,
  storefrontSession,
  storefrontUser,
  storefrontVerification,
} from "@perfume-aura/db";
import { lockAccountEmailsForTest } from "./commerce-test-lock";
import { dailyAccountEmails, dailyAccountEmailsPerVisitor } from "./customer-email-allowance";
import { closedCustomerCodePaths, closedCustomerPasswordPaths, customerEmailLimitCode } from "./customer-sign-in-code";

after(() => pool.end());

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["postgres:", "postgresql:"].includes(integrationDatabaseUrl.protocol));
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(
  integrationDatabaseUrl.pathname,
  /^\/perfume_aura_phase\d{2}_[a-z0-9]+(?:_[a-z0-9]+)*$/,
);
assert.equal(integrationDatabaseUrl.search, "");
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

const origin = "http://localhost:3000";
const sendPath = "/email-otp/send-verification-otp";
const signInPath = "/sign-in/email-otp";
// Without a trusted client IP, Better Auth keeps one shared bucket per path.
const rateLimitKeys = [sendPath, signInPath, "/sign-in/email", "/request-password-reset"]
  .map((path) => `no-trusted-ip|${path}`);
const clearRateLimits = () =>
  db.delete(storefrontRateLimit).where(or(
    inArray(storefrontRateLimit.key, rateLimitKeys),
    like(storefrontRateLimit.key, "account-email:%"),
  ));

const sentMail: { to: string; text: string }[] = [];
const createdEmails: string[] = [];
const originalEnvironment = { ...process.env };
let customerAuth: { handler: (request: Request) => Promise<Response> };

function newEmail(label: string): string {
  const email = `${label}-${randomUUID()}@example.test`;
  createdEmails.push(email);
  return email;
}

const post = (path: string, body: unknown) =>
  customerAuth.handler(new Request(`${origin}/api/customer-auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(body),
  }));

async function requestCode(email: string): Promise<string> {
  const response = await post(sendPath, { email, type: "sign-in" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  const mail = sentMail.at(-1);
  assert.equal(mail?.to, email);
  const code = /Your code: (\d{6})\n/u.exec(mail?.text ?? "")?.[1];
  assert.ok(code, "the email carries a six-digit code");
  return code;
}

const otherCode = (code: string) => (code === "000000" ? "000001" : "000000");

function issuedSessionCookie(response: Response): boolean {
  return response.headers.getSetCookie().some((cookie) => /session_token=[^;]+/u.test(cookie));
}

async function rowsFor(email: string) {
  const users = await db
    .select({ id: storefrontUser.id, name: storefrontUser.name, emailVerified: storefrontUser.emailVerified })
    .from(storefrontUser)
    .where(eq(storefrontUser.email, email));
  const [user] = users;
  if (!user) return { users, accounts: [], sessions: [] };
  return {
    users,
    accounts: await db.select({ providerId: storefrontAccount.providerId }).from(storefrontAccount).where(eq(storefrontAccount.userId, user.id)),
    sessions: await db.select({ id: storefrontSession.id }).from(storefrontSession).where(eq(storefrontSession.userId, user.id)),
  };
}

describe("signing in with an email code", () => {
  let unlockAccountEmails: () => Promise<void>;

  before(async () => {
    unlockAccountEmails = await lockAccountEmailsForTest();
    Object.assign(process.env, {
      CUSTOMER_AUTH_URL: origin,
      STOREFRONT_URL: origin,
      CUSTOMER_AUTH_SECRET: randomBytes(32).toString("base64"),
      CUSTOMER_SMTP_HOST: "smtp.resend.com",
      CUSTOMER_SMTP_PORT: "465",
      CUSTOMER_SMTP_SECURE: "true",
      CUSTOMER_SMTP_USER: "test-sender",
      CUSTOMER_SMTP_PASSWORD: randomBytes(16).toString("hex"),
      CUSTOMER_SMTP_FROM: "Perfume Aura <test-sender@perfumeaura.com>",
    });
    mock.method(nodemailer, "createTransport", () => ({
      sendMail: async (message: { to: string; text: string }) => {
        sentMail.push(message);
        return {};
      },
    }));
    const { createCustomerAuth } = await import("./customer-auth");
    customerAuth = createCustomerAuth();
  });

  beforeEach(async () => {
    sentMail.length = 0;
    await clearRateLimits();
  });

  after(async () => {
    mock.restoreAll();
    process.env = originalEnvironment;
    await clearRateLimits();
    for (const email of createdEmails) {
      await db.delete(storefrontUser).where(eq(storefrontUser.email, email));
      await db.delete(storefrontVerification).where(eq(storefrontVerification.identifier, `sign-in-otp-${email}`));
    }
    await unlockAccountEmails();
  });

  it("creates a verified account for a new email, and the code works once", async () => {
    const email = newEmail("new");
    const code = await requestCode(email);
    assert.deepEqual((await rowsFor(email)).users, [], "asking for a code creates nothing");
    const [stored] = await db.select({ value: storefrontVerification.value })
      .from(storefrontVerification)
      .where(eq(storefrontVerification.identifier, `sign-in-otp-${email}`));
    assert.ok(stored);
    assert.ok(!stored.value.includes(code), "the code is stored hashed");

    const response = await post(signInPath, { email, otp: code, name: "Code Customer" });
    assert.equal(response.status, 200);
    assert.equal(issuedSessionCookie(response), true);
    const rows = await rowsFor(email);
    assert.deepEqual(rows.users.map(({ name, emailVerified }) => ({ name, emailVerified })), [{ name: "Code Customer", emailVerified: true }]);
    assert.equal(rows.sessions.length, 1);

    const again = await post(signInPath, { email, otp: code });
    assert.equal(again.status, 400);
    assert.equal(issuedSessionCookie(again), false);
    assert.equal((await rowsFor(email)).sessions.length, 1);
  });

  it("refuses a wrong code, and the right one after three wrong tries", async () => {
    const email = newEmail("guess");
    const code = await requestCode(email);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const wrong = await post(signInPath, { email, otp: otherCode(code) });
      assert.equal(wrong.status, 400);
      assert.equal((await wrong.json()).code, "INVALID_OTP");
    }
    const locked = await post(signInPath, { email, otp: code });
    assert.equal(locked.status, 403);
    assert.equal((await locked.json()).code, "TOO_MANY_ATTEMPTS");
    assert.equal(issuedSessionCookie(locked), false);
    assert.deepEqual((await rowsFor(email)).users, []);
  });

  it("replaces the old code when a new one is sent", async () => {
    const email = newEmail("resend");
    const first = await requestCode(email);
    let second = await requestCode(email);
    if (second === first) second = await requestCode(email);
    assert.equal((await post(signInPath, { email, otp: first })).status, 400);
    assert.equal((await post(signInPath, { email, otp: second })).status, 200);
  });

  it("drops the password a stranger set on an email they never verified", async () => {
    const email = newEmail("claimed");
    const strangerPassword = randomBytes(18).toString("base64url");
    // Accounts opened with a password before that was closed can still look like this.
    const userId = `claimed-${randomUUID()}`;
    await db.insert(storefrontUser).values({ id: userId, name: "Stranger", email, emailVerified: false });
    await db.insert(storefrontAccount).values({
      id: randomUUID(), userId, accountId: userId, providerId: "credential", password: await hashPassword(strangerPassword),
    });
    assert.deepEqual((await rowsFor(email)).accounts, [{ providerId: "credential" }]);

    const code = await requestCode(email);
    const response = await post(signInPath, { email, otp: code });
    assert.equal(response.status, 200);
    const rows = await rowsFor(email);
    assert.equal(rows.users[0]?.emailVerified, true);
    assert.deepEqual(rows.accounts, []);
    assert.equal(rows.sessions.length, 1);
    const stranger = await post("/sign-in/email", { email, password: strangerPassword });
    assert.equal(stranger.status, 401);
    assert.equal(issuedSessionCookie(stranger), false);
  });

  it("limits how many codes one visitor can ask for", async () => {
    const statuses: number[] = [];
    for (let request = 0; request < 7; request += 1) {
      statuses.push((await post(sendPath, { email: newEmail("limit"), type: "sign-in" })).status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 429]);
    assert.equal(sentMail.length, 6);
  });

  it("stops account emails at the visitor's and the shop's daily limit", async () => {
    const clearShortLimit = () => db.delete(storefrontRateLimit).where(inArray(storefrontRateLimit.key, rateLimitKeys));
    const setUsed = (pattern: string, count: number) =>
      db.update(storefrontRateLimit).set({ count }).where(like(storefrontRateLimit.key, pattern));
    const ask = async () => {
      await clearShortLimit();
      return post(sendPath, { email: newEmail("daily"), type: "sign-in" });
    };
    assert.equal((await ask()).status, 200);
    await setUsed("account-email:visitor:%", dailyAccountEmailsPerVisitor - 1);
    assert.equal((await ask()).status, 200);
    const overShare = await ask();
    assert.equal(overShare.status, 429);
    assert.equal((await overShare.json()).code, customerEmailLimitCode);
    const [all] = await db.select({ count: storefrontRateLimit.count }).from(storefrontRateLimit)
      .where(eq(storefrontRateLimit.key, "account-email:all"));
    assert.equal(all?.count, 2, "a visitor over their share uses none of the rest");

    await setUsed("account-email:visitor:%", 0);
    await setUsed("account-email:all", dailyAccountEmails);
    assert.equal((await ask()).status, 429);
    assert.equal(sentMail.length, 2);
  });

  it("answers a password reset the same over the daily limit, and sends nothing", async () => {
    const email = newEmail("reset");
    await db.insert(storefrontUser).values({ id: `reset-${randomUUID()}`, name: "Reset", email, emailVerified: true });
    const ask = async (to: string) => {
      const response = await post("/request-password-reset", { email: to, redirectTo: `${origin}/account/recover` });
      return { status: response.status, body: await response.json() };
    };
    const sent = await ask(email);
    assert.equal(sent.status, 200);
    assert.equal(sentMail.length, 1);
    await db.update(storefrontRateLimit).set({ count: dailyAccountEmails })
      .where(eq(storefrontRateLimit.key, "account-email:all"));
    assert.deepEqual(await ask(email), sent);
    assert.equal(sentMail.length, 1);
  });

  it("keeps password sign-up and email links closed", async () => {
    const email = newEmail("closed");
    for (const path of closedCustomerPasswordPaths) {
      const response = await post(path, { name: "Closed", email, password: randomBytes(18).toString("base64url") });
      assert.equal(response.status, 404, path);
    }
    assert.deepEqual((await rowsFor(email)).users, []);
    assert.deepEqual(sentMail, []);
  });

  it("sends no other kind of code and keeps the unused code routes closed", async () => {
    const email = newEmail("other");
    await db.insert(storefrontUser).values({ id: `other-${randomUUID()}`, name: "Other", email, emailVerified: true });
    for (const type of ["email-verification", "forget-password"]) {
      await post(sendPath, { email, type });
    }
    assert.deepEqual(sentMail, []);
    for (const path of closedCustomerCodePaths) {
      assert.equal((await post(path, { email, otp: "000000" })).status, 404, path);
    }
    const { createCustomerAuth } = await import("./customer-auth");
    const served = Object.values(createCustomerAuth().api)
      .map((endpoint) => (endpoint as { path?: string }).path ?? "")
      .filter((path) => path.includes("email-otp"));
    assert.deepEqual(
      served.filter((path) => !closedCustomerCodePaths.includes(path)).sort(),
      [sendPath, signInPath].sort(),
      "a new code route must be closed or reviewed",
    );
  });
});
