import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { NextRequest } from "next/server";
import {
  and,
  commerceInquiries,
  db,
  eq,
  inquiryNotificationOutbox,
  lt,
  pool,
  sql,
  storefrontRateLimit,
} from "@perfume-aura/db";
import { POST } from "../app/api/inquiries/route";
import { inquiryRateLimitDigest } from "./inquiry-security";
import * as websiteInquirySecurity from "./inquiry-security";
import * as websiteInquiryNotificationOutbox from "./inquiry-notification-outbox";
import { asStorefrontRole, actAsStorefrontRole } from "./storefront-role-test";

after(() => pool.end());

actAsStorefrontRole();
const { claimInquiryRateLimit, deleteExpiredRateLimits } = asStorefrontRole(websiteInquirySecurity);
const { drainInquiryNotificationOutbox } = asStorefrontRole(websiteInquiryNotificationOutbox);

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_[a-z0-9_]+$/);

describe("inquiry throttling and notification delivery", () => {
  it("atomically enforces a hashed counter without persisting the raw identity", async () => {
    const rawEmail = `customer-${randomUUID()}@example.invalid`;
    const digest = inquiryRateLimitDigest(rawEmail, "inquiry-test-secret-that-is-long-enough-1234");
    const key = `inquiry:email:${digest}`;
    const now = new Date("2026-08-20T12:00:00.000Z");
    assert.equal(await claimInquiryRateLimit({ key, limit: 3, windowMilliseconds: 3_600_000, now }), true);
    assert.equal(await claimInquiryRateLimit({ key, limit: 3, windowMilliseconds: 3_600_000, now }), true);
    assert.equal(await claimInquiryRateLimit({ key, limit: 3, windowMilliseconds: 3_600_000, now }), true);
    assert.equal(await claimInquiryRateLimit({ key, limit: 3, windowMilliseconds: 3_600_000, now }), false);
    const [stored] = await db.select({ key: storefrontRateLimit.key }).from(storefrontRateLimit)
      .where(eq(storefrontRateLimit.key, key));
    assert.equal(stored?.key, key);
    assert.equal((stored?.key ?? "").includes(rawEmail), false);
  });

  it("resets the fixed window even when requests keep arriving inside it", async () => {
    const key = `inquiry:email:steady-${randomUUID()}`;
    const windowMilliseconds = 3_600_000;
    const start = new Date("2026-08-20T12:00:00.000Z").getTime();
    const claim = (offsetMinutes: number) => claimInquiryRateLimit({
      key,
      limit: 3,
      windowMilliseconds,
      now: new Date(start + offsetMinutes * 60_000),
    });
    assert.equal(await claim(0), true);
    assert.equal(await claim(50), true);
    assert.equal(await claim(55), true);
    assert.equal(await claim(59), false);
    // Every gap above is shorter than the window, but the window opened at 0.
    assert.equal(await claim(61), true);
    const [stored] = await db.select({ count: storefrontRateLimit.count, lastRequest: storefrontRateLimit.lastRequest })
      .from(storefrontRateLimit).where(eq(storefrontRateLimit.key, key));
    assert.deepEqual(stored, { count: 1, lastRequest: start + 61 * 60_000 + windowMilliseconds });
  });

  it("keeps an open window when Better Auth clears its own old counters", async () => {
    const key = `inquiry:email:cleared-${randomUUID()}`;
    const start = Date.now();
    const claim = (minutes: number) => claimInquiryRateLimit({
      key, limit: 1, windowMilliseconds: 3_600_000, now: new Date(start + minutes * 60_000),
    });
    assert.equal(await claim(0), true);
    // Better Auth shares the table and drops rows older than its longest limit, ten minutes.
    await db.delete(storefrontRateLimit).where(and(
      eq(storefrontRateLimit.key, key),
      lt(storefrontRateLimit.lastRequest, start + 50 * 60_000 - 600_000),
    ));
    assert.equal(await claim(50), false);
    assert.equal(await claim(61), true);
  });

  it("forgets a counter a day after its window ended", async () => {
    const now = new Date();
    const claim = (key: string, hoursAgo: number) => claimInquiryRateLimit({
      key, limit: 3, windowMilliseconds: 60_000, now: new Date(now.getTime() - hoursAgo * 3_600_000),
    });
    const [old, recent] = [randomUUID(), randomUUID()];
    await claim(old, 25);
    await claim(recent, 23);
    assert.ok(await deleteExpiredRateLimits(now) >= 1);
    const left = await db.select({ key: storefrontRateLimit.key }).from(storefrontRateLimit)
      .where(sql`${storefrontRateLimit.key} IN (${old}, ${recent})`);
    assert.deepEqual(left, [{ key: recent }]);
  });

  it("reclaims expired leases, joins PII only for sending, and persists retry state", async () => {
    const now = new Date("2026-08-20T12:05:00.000Z");
    const [successfulInquiry, retryInquiry] = await db.insert(commerceInquiries).values([
      { kind: "contact", name: "Successful Sender", email: "success@example.invalid", message: "Please tell me when the collection opens.", consentVersion: "test-v1" },
      { kind: "wholesale", name: "Retry Sender", email: "retry@example.invalid", businessName: "Retry Business", message: "Please share reviewed wholesale terms.", consentVersion: "test-v1" },
    ]).returning({ id: commerceInquiries.id });
    assert.ok(successfulInquiry && retryInquiry);
    await db.insert(inquiryNotificationOutbox).values([
      { inquiryId: successfulInquiry.id, nextAttemptAt: now },
      { inquiryId: retryInquiry.id, status: "processing", nextAttemptAt: now, leaseExpiresAt: new Date(now.getTime() - 1_000) },
    ]);
    const delivered: string[] = [];
    // A run that is out of time leaves the messages as it found them.
    assert.deepEqual(await drainInquiryNotificationOutbox({ now, isOutOfTime: () => true }), { sent: 0, failed: 0 });
    const result = await drainInquiryNotificationOutbox({
      now,
      sendImplementation: async (notification) => {
        delivered.push(notification.email);
        if (notification.email === "retry@example.invalid") throw new Error("simulated SMTP failure");
      },
    });
    assert.deepEqual(result, { sent: 1, failed: 1 });
    assert.deepEqual(delivered.sort(), ["retry@example.invalid", "success@example.invalid"]);
    const rows = await db.select({
      inquiryId: inquiryNotificationOutbox.inquiryId,
      status: inquiryNotificationOutbox.status,
      attemptCount: inquiryNotificationOutbox.attemptCount,
      leaseExpiresAt: inquiryNotificationOutbox.leaseExpiresAt,
      errorCode: inquiryNotificationOutbox.errorCode,
    }).from(inquiryNotificationOutbox)
      .where(eq(inquiryNotificationOutbox.kind, "support_inquiry_received"));
    const successful = rows.find((row) => row.inquiryId === successfulInquiry.id);
    const retry = rows.find((row) => row.inquiryId === retryInquiry.id);
    assert.deepEqual({ status: successful?.status, attempts: successful?.attemptCount, lease: successful?.leaseExpiresAt }, { status: "sent", attempts: 1, lease: null });
    assert.deepEqual({ status: retry?.status, attempts: retry?.attemptCount, lease: retry?.leaseExpiresAt, error: retry?.errorCode }, { status: "failed", attempts: 1, lease: null, error: "delivery_failed" });
  });

  it("does not let a stale worker overwrite a newer outbox claim", async () => {
    const now = new Date("2026-08-20T12:10:00.000Z");
    const [inquiry] = await db.insert(commerceInquiries).values({
      kind: "contact",
      name: "Lease Fence",
      email: "lease-fence@example.invalid",
      message: "Please verify that stale delivery workers cannot overwrite a newer claim.",
      consentVersion: "test-v1",
    }).returning({ id: commerceInquiries.id });
    assert.ok(inquiry);
    const [outbox] = await db.insert(inquiryNotificationOutbox).values({
      inquiryId: inquiry.id,
      nextAttemptAt: now,
    }).returning({ id: inquiryNotificationOutbox.id });
    assert.ok(outbox);

    const result = await drainInquiryNotificationOutbox({
      now,
      sendImplementation: async () => {
        await db.update(inquiryNotificationOutbox).set({
          status: "processing",
          attemptCount: sql`${inquiryNotificationOutbox.attemptCount} + 1`,
          leaseExpiresAt: new Date(now.getTime() + 4 * 60 * 1_000),
        }).where(eq(inquiryNotificationOutbox.id, outbox.id));
      },
    });
    assert.deepEqual(result, { sent: 0, failed: 0 });
    const [stored] = await db.select({
      attemptCount: inquiryNotificationOutbox.attemptCount,
      status: inquiryNotificationOutbox.status,
    }).from(inquiryNotificationOutbox).where(eq(inquiryNotificationOutbox.id, outbox.id));
    assert.deepEqual(stored, { attemptCount: 2, status: "processing" });
  });

  it("says a message over the limit was not sent, instead of thanking for it", async () => {
    const settings = {
      STOREFRONT_INQUIRIES_ENABLED: "true",
      STOREFRONT_INQUIRY_CONSENT_VERSION: "test-v1",
      STOREFRONT_INQUIRY_RATE_LIMIT_SECRET: "inquiry-test-secret-that-is-long-enough-1234",
      STOREFRONT_INQUIRY_TRUSTED_IP_HEADER: "x-real-ip",
      STOREFRONT_URL: "https://perfumeaura.com",
    };
    const previous = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
    Object.assign(process.env, settings);
    const email = `limit-${randomUUID()}@example.invalid`;
    const send = () => POST(new NextRequest("https://perfumeaura.com/api/inquiries", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://perfumeaura.com", "x-real-ip": "203.0.113.77" },
      body: JSON.stringify({
        kind: "contact", name: "Limit", email, message: "A message that is long enough.", consentAccepted: true,
      }),
    }));
    const saved = () => db.select({ id: commerceInquiries.id }).from(commerceInquiries)
      .where(eq(commerceInquiries.email, email));
    try {
      for (let message = 0; message < 3; message += 1) assert.equal((await send()).status, 202);
      const refused = await send();
      assert.equal(refused.status, 429);
      assert.match((await refused.json()).error, /was not sent.*Call or WhatsApp us on \+91/);
      assert.equal((await saved()).length, 3);
    } finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      for (const { id } of await saved()) {
        await db.delete(inquiryNotificationOutbox).where(eq(inquiryNotificationOutbox.inquiryId, id));
        await db.delete(commerceInquiries).where(eq(commerceInquiries.id, id));
      }
    }
  });
});
