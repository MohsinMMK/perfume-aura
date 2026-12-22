import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { after, before, describe, it, mock } from "node:test";
import nodemailer from "nodemailer";
import {
  and,
  db,
  eq,
  inArray,
  storefrontAccount,
  storefrontRateLimit,
  storefrontSession,
  storefrontUser,
} from "@perfume-aura/db";
import { customerGoogleEmailNotVerifiedCode } from "./customer-auth-google-errors";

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
const googleClientId = `phase-test-${randomUUID()}.apps.googleusercontent.com`;
const rateLimitKeys = ["no-trusted-ip|/one-tap/callback", "no-trusted-ip|/sign-up/email"];
const googleCertsUrl = "https://www.googleapis.com/oauth2/v3/certs";
const keyId = `test-${randomUUID()}`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

/** A Google-shaped RS256 id token signed by this test's own key. */
function googleIdToken(claims: Readonly<{ sub: string; email: string; emailVerified: boolean }>) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", kid: keyId, typ: "JWT" }));
  const payload = base64url(JSON.stringify({
    iss: "https://accounts.google.com",
    aud: googleClientId,
    sub: claims.sub,
    email: claims.email,
    email_verified: claims.emailVerified,
    name: "Phase Test",
    iat: now,
    exp: now + 600,
  }));
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), privateKey);
  return `${header}.${payload}.${base64url(signature)}`;
}

const sentMail: unknown[] = [];
const createdEmails: string[] = [];
const originalFetch = globalThis.fetch;
const originalEnvironment = { ...process.env };
let customerAuth: { handler: (request: Request) => Promise<Response> };

async function oneTap(idToken: string): Promise<Response> {
  return customerAuth.handler(new Request(`${origin}/api/customer-auth/one-tap/callback`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ idToken, callbackURL: "/account" }),
  }));
}

function issuedSessionCookie(response: Response): boolean {
  return response.headers.getSetCookie().some((cookie) => /session_token=[^;]+/u.test(cookie));
}

async function rowsFor(email: string, sub: string) {
  const users = await db
    .select({ id: storefrontUser.id, emailVerified: storefrontUser.emailVerified })
    .from(storefrontUser)
    .where(eq(storefrontUser.email, email));
  const accounts = await db
    .select({ userId: storefrontAccount.userId })
    .from(storefrontAccount)
    .where(and(eq(storefrontAccount.providerId, "google"), eq(storefrontAccount.accountId, sub)));
  const sessions = users[0]
    ? await db
      .select({ id: storefrontSession.id })
      .from(storefrontSession)
      .where(eq(storefrontSession.userId, users[0].id))
    : [];
  return { users, accounts, sessions };
}

describe("unverified Google identity cannot take over an email", () => {
  before(async () => {
    Object.assign(process.env, {
      CUSTOMER_AUTH_URL: origin,
      STOREFRONT_URL: origin,
      CUSTOMER_AUTH_SECRET: randomBytes(32).toString("base64"),
      CUSTOMER_GOOGLE_CLIENT_ID: googleClientId,
      CUSTOMER_GOOGLE_CLIENT_SECRET: randomBytes(16).toString("hex"),
      // Valid-looking SMTP settings so a verification email would be attempted;
      // the transport below records it instead of sending.
      CUSTOMER_SMTP_HOST: "smtp.hostinger.com",
      CUSTOMER_SMTP_PORT: "465",
      CUSTOMER_SMTP_SECURE: "true",
      CUSTOMER_SMTP_USER: "test-sender@example.test",
      CUSTOMER_SMTP_PASSWORD: randomBytes(16).toString("hex"),
      CUSTOMER_SMTP_FROM: "Perfume Aura <test-sender@perfumeaura.com>",
    });
    mock.method(nodemailer, "createTransport", () => ({
      sendMail: async (message: unknown) => {
        sentMail.push(message);
        return {};
      },
    }));
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: keyId, alg: "RS256", use: "sig" };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === googleCertsUrl) {
        return new Response(JSON.stringify({ keys: [jwk] }), {
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`Unexpected network request in test: ${url} ${init?.method ?? "GET"}`);
    }) as typeof fetch;
    // Without a trusted client IP, Better Auth keeps one shared bucket per
    // path; start each run of this file from empty buckets.
    await db.delete(storefrontRateLimit).where(inArray(storefrontRateLimit.key, rateLimitKeys));
    const { createCustomerAuth } = await import("./customer-auth");
    customerAuth = createCustomerAuth();
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    mock.restoreAll();
    process.env = originalEnvironment;
    await db.delete(storefrontRateLimit).where(inArray(storefrontRateLimit.key, rateLimitKeys));
    for (const email of createdEmails) {
      await db.delete(storefrontUser).where(eq(storefrontUser.email, email));
    }
  });

  it("refuses the identity before any user, account, session or email exists", async () => {
    const victimEmail = `victim-${randomUUID()}@example.test`;
    const attackerSub = `attacker-${randomUUID()}`;
    createdEmails.push(victimEmail);
    const attackerToken = googleIdToken({ sub: attackerSub, email: victimEmail, emailVerified: false });

    // Step 1: the attacker's Google account claims the victim's email, unverified.
    const first = await oneTap(attackerToken);
    const firstBody = await first.json();

    // Step 2: the victim opens every verification email they received. Before
    // the gate, this verified the user row the attacker's identity created.
    const verificationLinks = sentMail.flatMap((message) =>
      (message as { text?: string }).text?.match(/https?:\/\/\S+\/verify-email\?\S+/u) ?? [],
    );
    for (const link of verificationLinks) {
      await customerAuth.handler(new Request(link, { headers: { origin } }));
    }

    // Step 3: the attacker returns with the same Google account.
    const second = await oneTap(attackerToken);
    const secondBody = await second.json();

    assert.equal(issuedSessionCookie(second), false, "attacker must not get a session");
    assert.equal(issuedSessionCookie(first), false);
    assert.deepEqual(await rowsFor(victimEmail, attackerSub), {
      users: [],
      accounts: [],
      sessions: [],
    });
    assert.deepEqual(verificationLinks, []);
    assert.deepEqual(sentMail, []);
    for (const [response, body] of [[first, firstBody], [second, secondBody]] as const) {
      assert.equal(response.status, 403);
      assert.equal(body.code, customerGoogleEmailNotVerifiedCode);
    }
  });

  it("never attaches an unverified Google identity to an existing unverified account", async () => {
    sentMail.length = 0;
    const victimEmail = `password-victim-${randomUUID()}@example.test`;
    const attackerSub = `attacker-${randomUUID()}`;
    createdEmails.push(victimEmail);
    const victimId = `password-victim-${randomUUID()}`;
    await db.insert(storefrontUser).values({
      id: victimId,
      name: "Password Victim",
      email: victimEmail,
      emailVerified: false,
    });

    const response = await oneTap(
      googleIdToken({ sub: attackerSub, email: victimEmail, emailVerified: false }),
    );
    assert.equal(response.status, 401);
    assert.equal((await response.json()).message, "account not linked");
    assert.equal(issuedSessionCookie(response), false);
    const rows = await rowsFor(victimEmail, attackerSub);
    assert.deepEqual(rows.users, [{ id: victimId, emailVerified: false }]);
    assert.deepEqual(rows.accounts, []);
    assert.deepEqual(rows.sessions, []);
    assert.deepEqual(sentMail, []);
  });

  it("still signs up a customer whose Google email is verified", async () => {
    sentMail.length = 0;
    const email = `verified-${randomUUID()}@example.test`;
    const sub = `verified-${randomUUID()}`;
    createdEmails.push(email);

    const response = await oneTap(googleIdToken({ sub, email, emailVerified: true }));
    assert.equal(response.status, 200);
    assert.equal(issuedSessionCookie(response), true);
    const rows = await rowsFor(email, sub);
    assert.equal(rows.users.length, 1);
    assert.equal(rows.users[0]?.emailVerified, true);
    assert.deepEqual(rows.accounts, [{ userId: rows.users[0]?.id }]);
    assert.equal(rows.sessions.length, 1);
    assert.deepEqual(sentMail, []);
  });

  it("leaves email sign-up working: unverified user, verification email, no session", async () => {
    sentMail.length = 0;
    const email = `email-signup-${randomUUID()}@example.test`;
    createdEmails.push(email);

    const response = await customerAuth.handler(new Request(`${origin}/api/customer-auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({
        name: "Email Customer",
        email,
        password: randomBytes(18).toString("base64url"),
        callbackURL: "/account",
      }),
    }));
    assert.equal(response.status, 200);
    assert.equal(issuedSessionCookie(response), false);
    const [user] = await db
      .select({ emailVerified: storefrontUser.emailVerified })
      .from(storefrontUser)
      .where(eq(storefrontUser.email, email));
    assert.deepEqual(user, { emailVerified: false });
    assert.equal(sentMail.length, 1);
    assert.equal((sentMail[0] as { to?: string }).to, email);
  });
});
