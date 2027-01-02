import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, describe, it, mock } from "node:test";
import { isCustomerSignedIn } from "./customer-session-client";

const answer = (body: unknown, status = 200) => async () => Response.json(body, { status });

describe("customer session request", () => {
  afterEach(() => mock.restoreAll());

  it("shares one request between callers that ask together, and asks again later", async () => {
    const request = mock.method(globalThis, "fetch", answer({ user: { id: "customer" } }));
    assert.deepEqual(await Promise.all([isCustomerSignedIn(), isCustomerSignedIn()]), [true, true]);
    assert.equal(request.mock.callCount(), 1);
    request.mock.mockImplementation(answer(null));
    assert.equal(await isCustomerSignedIn(), false);
    assert.equal(request.mock.callCount(), 2);
  });

  it("does not call a visitor signed out when the answer never came", async () => {
    const request = mock.method(globalThis, "fetch", answer({}, 503));
    assert.equal(await isCustomerSignedIn(), null);
    request.mock.mockImplementation(async () => {
      throw new TypeError("offline");
    });
    assert.equal(await isCustomerSignedIn(), null);
  });

  it("is the only place that asks, and the read is never rate limited", async () => {
    const [header, oneTap, auth] = await Promise.all([
      readFile(new URL("../components/customer-header-navigation.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/google-one-tap-prompt.tsx", import.meta.url), "utf8"),
      readFile(new URL("./customer-auth.ts", import.meta.url), "utf8"),
    ]);
    for (const source of [header, oneTap]) {
      assert.match(source, /isCustomerSignedIn\(\)/u);
      assert.doesNotMatch(source, /get-session/u);
    }
    assert.match(auth, /"\/get-session": false,/u);
  });
});
