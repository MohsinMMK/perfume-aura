import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { readJpegSize, readWebpSize } from "./photo-size";

const image = (name: string) => readFile(new URL(`../../storefront/public/images/${name}`, import.meta.url));

it("reads a photo's size from its own bytes, and nothing from any other file", async () => {
  const webp = await image("bottle-50ml.webp");
  const jpeg = await image("share/azure-tides-50ml.jpg");
  assert.deepEqual(readWebpSize(webp), { width: 720, height: 1377 });
  assert.deepEqual(readJpegSize(jpeg), { width: 1200, height: 630 });
  assert.equal(readWebpSize(jpeg), null);
  assert.equal(readJpegSize(webp), null);
  assert.equal(readJpegSize(jpeg.subarray(0, 12)), null);
  assert.equal(readJpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
});
