import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

process.env.BETTER_AUTH_SECRET ??= "orders-to-pack-test-only-secret-value-0000";
process.env.DATABASE_URL ??= "postgres://unused:unused@127.0.0.1:1/unused";

const opsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("orders to pack count endpoint", () => {
  async function call(user: { role?: string; twoFactorEnabled?: boolean } | null) {
    const { ordersToPackResponse } = await import("./orders-to-pack");
    let reads = 0;
    const response = await ordersToPackResponse({
      readSession: async () => (user ? { user } : null),
      readCount: async () => {
        reads += 1;
        return 3;
      },
    });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return { status: response.status, body: await response.json() as unknown, reads };
  }

  it("gives owner and staff the number and nothing else", async () => {
    for (const role of ["owner", "staff"]) {
      assert.deepEqual(await call({ role, twoFactorEnabled: true }), { status: 200, body: { count: 3 }, reads: 1 });
    }
  });

  it("refuses everyone else before reading the count", async () => {
    assert.deepEqual(await call(null), { status: 401, body: { error: "unauthenticated" }, reads: 0 });
    for (const role of ["user", "owner,staff", undefined]) {
      const result = await call({ ...(role ? { role } : {}), twoFactorEnabled: true });
      assert.deepEqual(result, { status: 403, body: { error: "forbidden" }, reads: 0 });
    }
  });

  it("hides a database failure", async (context) => {
    context.mock.method(console, "error", () => undefined);
    const { ordersToPackResponse } = await import("./orders-to-pack");
    const response = await ordersToPackResponse({
      readSession: async () => ({ user: { role: "owner", twoFactorEnabled: true } }),
      readCount: async () => {
        throw new Error("connection to 10.0.0.1 refused");
      },
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  });

  it("never extends a session or refreshes the page while polling", async () => {
    const [route, hook] = await Promise.all([
      readFile(resolve(opsRoot, "app/api/commerce/orders-to-pack/route.ts"), "utf8"),
      readFile(resolve(opsRoot, "components/navigation/use-orders-to-pack.ts"), "utf8"),
    ]);
    assert.match(route, /query: \{ disableRefresh: true \}/);
    assert.doesNotMatch(hook, /router\.refresh/);
    assert.match(hook, /visibilityState !== "visible"/);
  });
});
