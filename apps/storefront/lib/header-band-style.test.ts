import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";

// The site header is cream and has no background of its own. On a cream page it
// disappears, and on a dark page the text scrolls through it.
it("puts the dark header band on every page that starts right under the header", async () => {
  const root = new URL("../app/", import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((file) => /(?:page|layout)\.tsx$/u.test(file));
  const cream: string[] = [];
  const dark: string[] = [];
  for (const file of files) {
    const source = await readFile(new URL(file.split("/").map(encodeURIComponent).join("/"), root), "utf8");
    const firstSection = /<section[^>]*className="([^"]*)"/u.exec(source)?.[1] ?? "";
    // `pt-28` is the room a page leaves under the fixed header.
    if (!/(?<![\w:-])pt-28(?![\w-])/u.test(firstSection)) continue;
    if (firstSection.includes("bg-[var(--aura-ivory)]")) cream.push(file);
    else if (/^dark\s/u.test(firstSection)) dark.push(file);
    else continue;
    assert.match(source, /<HeaderBand \/>/u, file);
  }
  assert.deepEqual(cream, ["find-your-scent/page.tsx"]);
  assert.deepEqual(dark.sort(), ["account/layout.tsx", "cart/page.tsx", "order/[token]/page.tsx"]);
});

// Account, cart, order and checkout share one dark surface (COM-ADR-040).
it("keeps cream backgrounds and one-off colours out of account, cart, order and checkout", async () => {
  const names = [
    ...(await readdir(new URL("../components/", import.meta.url)))
      .filter((name) => /^(?:account|address|cart|checkout|claim|customer-re|delete-account|form-field|order|password|reset|section-card|google-)/u.test(name))
      // The frame behind a product photo keeps the photo's own tone.
      .filter((name) => name !== "cart-line-image.tsx")
      .map((name) => `../components/${name}`),
    ...(await readdir(new URL("../app/", import.meta.url), { recursive: true }))
      .filter((name) => /^(?:account|cart|checkout|order)\/.*\.tsx$/u.test(name))
      .map((name) => `../app/${name.split("/").map(encodeURIComponent).join("/")}`),
  ];
  assert.ok(names.length > 40, String(names.length));
  for (const name of names) {
    const source = await readFile(new URL(name, import.meta.url), "utf8");
    assert.doesNotMatch(source, /(?:bg|text|border|ring)-(?:\[(?:#|var\(--aura-(?!radius|gutter))|black|white|red-|emerald-)/u, name);
    assert.doesNotMatch(source, /<(?:button|input|select|textarea)[\s>]/u, `${name}: use packages/ui`);
  }
});
