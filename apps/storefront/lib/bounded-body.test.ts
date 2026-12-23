import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readBoundedJson, readBoundedText } from "./bounded-body";

function post(body: BodyInit | null, headers?: HeadersInit): Request {
  return new Request("https://perfumeaura.com/api/cart", { method: "POST", body, ...(headers ? { headers } : {}) });
}

describe("bounded request bodies", () => {
  it("reads JSON up to the limit and refuses more, with or without a declared length", async () => {
    assert.deepEqual(await readBoundedJson(post(JSON.stringify({ message: "hello" }))), { message: "hello" });
    const large = JSON.stringify({ message: "x".repeat(9 * 1024) });
    assert.equal(await readBoundedJson(post(large)), null);
    assert.equal(await readBoundedJson(post("{}", { "content-length": "9000" })), null);
    assert.deepEqual(await readBoundedJson(post(large), 32 * 1024), JSON.parse(large));
  });

  it("answers null for a missing body, broken JSON and broken UTF-8", async () => {
    assert.equal(await readBoundedJson(post(null)), null);
    assert.equal(await readBoundedJson(post("{")), null);
    assert.equal(await readBoundedText(post(new Uint8Array([0xff, 0xfe]))), null);
  });

  it("keeps the text exactly as sent, which a webhook signature needs", async () => {
    const body = '{ "a":1,\n "b": "₹" }';
    assert.equal(await readBoundedText(post(body)), body);
  });
});
