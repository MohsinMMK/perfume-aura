/** Owner sign-up by email code, against a guarded disposable loopback PostgreSQL. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

const baseUrl = "http://localhost:3000";
const prefix = `owner-setup-${randomUUID().slice(0, 8)}`;
const email = `${prefix}-owner@example.com`;
const password = "Owner setup password 123";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.BETTER_AUTH_SECRET = "owner-setup-local-test-secret-of-thirty-two-characters";
process.env.BETTER_AUTH_URL = baseUrl;
process.env.NODE_ENV = "test";

describe("owner sign-up with an email code", { concurrency: false }, () => {
  let api: typeof import("@perfume-aura/db");
  let auth: ReturnType<typeof import("./auth").createAuth>;
  let isOwnerSetupOpen: typeof import("./owner-setup").isOwnerSetupOpen;
  const sent: Array<{ to: string; code: string }> = [];

  async function post(path: string, body: unknown, origin = baseUrl): Promise<Response> {
    // Each call is its own visitor window; the limits have their own test.
    await api.pool.query("DELETE FROM rate_limit");
    return auth.handler(request(path, body, origin));
  }
  function request(path: string, body: unknown, origin = baseUrl): Request {
    return new Request(`${baseUrl}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, "x-forwarded-for": "127.0.0.1" },
      body: JSON.stringify(body),
    });
  }
  const ask = (to = email) => post("/owner-setup/request-code", { email: to });
  const finish = (code: string, to = email) =>
    post("/owner-setup/complete", { email: to, code, password });
  const signIn = (to = email, secret = password) =>
    post("/sign-in/email", { email: to, password: secret });
  const errorCode = async (response: Response) =>
    ((await response.json()) as { code?: string }).code;
  const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

  async function askForCode(): Promise<string> {
    const before = sent.length;
    assert.equal((await ask()).status, 200);
    assert.equal(sent.length, before + 1);
    return sent[before]!.code;
  }
  const allowNextCode = () =>
    api.pool.query(
      "UPDATE verification SET created_at = created_at - interval '2 minutes' WHERE identifier = $1",
      [`owner-setup-code:${email}`],
    );
  async function owners() {
    return (await api.pool.query(`SELECT id, email, email_verified FROM "user" WHERE role = 'owner'`)).rows;
  }

  async function clear(): Promise<void> {
    const client = await api.pool.connect();
    try {
      await client.query("BEGIN");
      // Only this isolated cleanup may pass the last-owner trigger.
      await client.query("SET LOCAL session_replication_role = replica");
      const people = `(SELECT id FROM "user" WHERE email LIKE $1)`;
      const args = [`${prefix}%`];
      await client.query(`DELETE FROM ops_audit_events WHERE actor_user_id IN ${people}`, args);
      for (const table of ["two_factor", "session", "account"]) {
        await client.query(`DELETE FROM ${table} WHERE user_id IN ${people}`, args);
      }
      await client.query(`DELETE FROM "user" WHERE email LIKE $1`, args);
      await client.query("DELETE FROM verification WHERE identifier LIKE $1", [`%${prefix}%`]);
      await client.query("DELETE FROM rate_limit");
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    sent.length = 0;
  }

  before(async () => {
    api = (await import("./test-database")).database;
    const { createAuth } = await import("./auth");
    ({ isOwnerSetupOpen } = await import("./owner-setup"));
    auth = createAuth({
      deliverPasswordResetEmail: async () => undefined,
      deliverOwnerSetupCode: async (mail) => {
        sent.push(mail);
      },
    });
  });
  beforeEach(async () => {
    process.env.OPS_OWNER_SETUP_EMAIL = email;
    await clear();
  });
  after(async () => {
    delete process.env.OPS_OWNER_SETUP_EMAIL;
    await clear();
    await api.pool.end();
  });

  it("creates the owner, who can then sign in", async () => {
    assert.equal(await isOwnerSetupOpen(email), true);
    const code = await askForCode();
    assert.match(code, /^\d{6}$/);
    assert.equal(sent[0]!.to, email);
    assert.equal((await signIn()).status, 401);

    assert.equal((await finish(code)).status, 200);
    const [owner, ...others] = await owners();
    assert.equal(others.length, 0);
    assert.equal(owner.email, email);
    assert.equal(owner.email_verified, true);
    assert.equal((await signIn()).status, 200);

    // Finished: the code is spent and no new one is sent.
    assert.equal(await isOwnerSetupOpen(email), false);
    assert.equal(await errorCode(await finish(code)), "OWNER_SETUP_INVALID_CODE");
    assert.equal((await ask()).status, 200);
    assert.equal(sent.length, 1);
  });

  it("is closed without the setting, and never opens public sign-up", async () => {
    delete process.env.OPS_OWNER_SETUP_EMAIL;
    assert.equal((await ask()).status, 404);
    assert.equal((await finish("123456")).status, 404);
    process.env.OPS_OWNER_SETUP_EMAIL = email;
    const response = await post("/sign-up/email", { name: "X", email, password });
    assert.equal(response.status, 400);
    assert.equal((await owners()).length, 0);
  });

  it("answers the same for another address and sends it nothing", async () => {
    const other = `${prefix}-other@example.com`;
    const [right, not] = [await ask(), await ask(other)];
    assert.equal(not.status, right.status);
    assert.equal(await not.text(), await right.text());
    assert.deepEqual(sent.map(({ to }) => to), [email]);
    assert.equal(await errorCode(await finish(sent[0]!.code, other)), "OWNER_SETUP_INVALID_CODE");
    assert.equal((await owners()).length, 0);
  });

  it("stops a code after three wrong tries", async () => {
    const code = await askForCode();
    assert.equal(await errorCode(await finish(wrong(code))), "OWNER_SETUP_INVALID_CODE");
    assert.equal(await errorCode(await finish(wrong(code))), "OWNER_SETUP_INVALID_CODE");
    assert.equal(await errorCode(await finish(wrong(code))), "OWNER_SETUP_CODE_EXPIRED");
    assert.equal(await errorCode(await finish(code)), "OWNER_SETUP_CODE_EXPIRED");
    assert.equal((await owners()).length, 0);
  });

  it("refuses an old code, and a code that a newer one replaced", async () => {
    const first = await askForCode();
    assert.equal((await ask()).status, 200);
    assert.equal(sent.length, 1, "no second email inside a minute");
    await allowNextCode();
    const second = await askForCode();
    if (first !== second) {
      assert.equal(await errorCode(await finish(first)), "OWNER_SETUP_INVALID_CODE");
    }
    await api.pool.query("UPDATE verification SET expires_at = now() - interval '1 second' WHERE identifier = $1", [
      `owner-setup-code:${email}`,
    ]);
    assert.equal(await errorCode(await finish(second)), "OWNER_SETUP_CODE_EXPIRED");
  });

  it("sends at most twenty codes a day", async () => {
    await askForCode();
    await api.pool.query("UPDATE verification SET value = '20' WHERE identifier = $1", [
      `owner-setup-allowance:${email}`,
    ]);
    await allowNextCode();
    assert.equal((await ask()).status, 200);
    assert.equal(sent.length, 1);
  });

  it("keeps the code out of the database", async () => {
    const code = await askForCode();
    const { rows } = await api.pool.query("SELECT value FROM verification WHERE identifier = $1", [
      `owner-setup-code:${email}`,
    ]);
    assert.match(rows[0].value, /^[0-9a-f]{64}:0$/);
    assert.ok(!rows[0].value.startsWith(code));
  });

  it("moves an existing owner to the new email and ends old access", async () => {
    const { ensureOwnerAccount } = await import("./owner-maintenance");
    const oldEmail = `${prefix}-old@example.com`;
    const oldPassword = "Old owner password 123";
    const { userId } = await ensureOwnerAccount({ email: oldEmail, password: oldPassword });
    assert.equal((await signIn(oldEmail, oldPassword)).status, 200);
    await api.pool.query(
      `INSERT INTO verification (id, identifier, value, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')`,
      [randomUUID(), `reset-password:${prefix}`, userId],
    );

    assert.equal((await finish(await askForCode())).status, 200);
    const [owner, ...others] = await owners();
    assert.equal(others.length, 0);
    assert.deepEqual([owner.id, owner.email], [userId, email]);
    const left = await api.pool.query(
      `SELECT (SELECT count(*)::int FROM session WHERE user_id = $1) AS sessions,
              (SELECT count(*)::int FROM verification WHERE value = $1) AS resets,
              (SELECT metadata FROM ops_audit_events WHERE target_id = $1 AND action = 'owner.setup.moved') AS audit`,
      [userId],
    );
    assert.equal(left.rows[0].sessions, 0);
    assert.equal(left.rows[0].resets, 0);
    assert.deepEqual(left.rows[0].audit, { sessions_revoked: 1 });
    assert.equal((await signIn(oldEmail, oldPassword)).status, 401);
    assert.equal((await signIn()).status, 200);
  });

  it("stays shut for an owner with sign-in codes and for a taken address", async () => {
    const { ensureOwnerAccount } = await import("./owner-maintenance");
    const { userId } = await ensureOwnerAccount({ email: `${prefix}-old@example.com`, password });
    const code = await askForCode();
    await api.pool.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [userId]);
    assert.equal(await isOwnerSetupOpen(email), false);
    assert.equal(await errorCode(await finish(code)), "OWNER_SETUP_INVALID_CODE");

    await api.pool.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [userId]);
    await api.pool.query(
      `INSERT INTO "user" (id, name, email, email_verified, role) VALUES ($1, 'Staff', $2, true, 'staff')`,
      [randomUUID(), email],
    );
    assert.equal(await isOwnerSetupOpen(email), false);
    assert.equal(await errorCode(await finish(code)), "OWNER_SETUP_INVALID_CODE");
    assert.equal((await owners())[0].id, userId);
  });

  it("refuses other origins, short passwords and too many tries", async () => {
    assert.equal((await post("/owner-setup/request-code", { email }, "https://evil.example")).status, 403);
    const code = await askForCode();
    assert.equal((await post("/owner-setup/complete", { email, code, password: "short" })).status, 400);
    assert.equal((await owners()).length, 0);

    await api.pool.query("DELETE FROM rate_limit");
    const statuses: number[] = [];
    for (let index = 0; index < 6; index += 1) {
      statuses.push((await auth.handler(request("/owner-setup/complete", {
        email: `${prefix}-other@example.com`, code: "123456", password,
      }))).status);
    }
    assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
  });
});
