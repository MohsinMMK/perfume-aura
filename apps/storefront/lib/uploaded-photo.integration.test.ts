import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, it } from "node:test";
import { db, pool, productPhotoFiles } from "@perfume-aura/db";
import * as route from "../app/images/uploads/[file]/route";
import { actAsStorefrontRole, asStorefrontRole } from "./storefront-role-test";

after(() => pool.end());

actAsStorefrontRole();
const { GET } = asStorefrontRole({ GET: route.GET });
const get = (file: string) => GET(new Request("https://perfumeaura.com/"), { params: Promise.resolve({ file }) });

it("serves an uploaded photo for good, and only by its exact name", async () => {
  const content = await readFile(new URL("../public/images/bottle-50ml.webp", import.meta.url));
  const sha256 = createHash("sha256").update(content).digest("hex");
  await db.insert(productPhotoFiles).values({ sha256, contentType: "image/webp", width: 720, height: 1377, content });

  const response = await get(`${sha256}.webp`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.ok(content.equals(Buffer.from(await response.arrayBuffer())));

  for (const file of [`${sha256}.jpg`, `${sha256}.svg`, sha256, `${"0".repeat(64)}.webp`, "../secret.webp"]) {
    const missing = await get(file);
    assert.deepEqual([missing.status, missing.headers.get("cache-control")], [404, "no-store"], file);
  }
});
