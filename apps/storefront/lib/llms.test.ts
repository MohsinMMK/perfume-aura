import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLlmsText } from "./llms";
import { discoverySitemapEntries } from "./seo";
import { dynamic, GET } from "../app/llms.txt/route";

const origin = "https://perfumeaura.com";

describe("llms.txt", () => {
  it("says the shop is closed while the release is closed", async () => {
    assert.equal(dynamic, "force-dynamic");
    const response = await GET();
    assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
    const text = await response.text();
    assert.equal(text, createLlmsText(origin, { isCatalogOpen: false, isCheckoutOpen: false }));
    assert.match(text, /The online catalog and checkout are not open yet\./);
    assert.match(text, /or an open online store\./);
    assert.doesNotMatch(text, /\/shop|sitemap\.xml/);
  });

  it("lists every indexable page", () => {
    const text = createLlmsText(origin, { isCatalogOpen: false, isCheckoutOpen: false });
    for (const { path } of discoverySitemapEntries) assert.ok(text.includes(`- ${origin}${path || "/"}\n`), path);
  });

  it("opens the catalog and the checkout separately", () => {
    const catalog = createLlmsText(origin, { isCatalogOpen: true, isCheckoutOpen: false });
    assert.match(catalog, /- https:\/\/perfumeaura\.com\/shop\n/);
    assert.match(catalog, /Online checkout is not open yet\./);
    assert.match(catalog, /or an open online checkout\./);
    assert.doesNotMatch(catalog, /pay by UPI|catalog and checkout are not open/);
    const checkout = createLlmsText(origin, { isCatalogOpen: true, isCheckoutOpen: true });
    assert.match(checkout, /buy online with an account, pay by UPI, and get delivery across India, to PIN codes road couriers reach\./);
    assert.doesNotMatch(checkout, /not open yet|open online checkout/);
  });
});
