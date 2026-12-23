import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";

// The site header is cream, so it disappears on a page that opens on cream.
it("puts the dark header band on every page that opens on a cream background", async () => {
  const root = new URL("../app/", import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((file) => /(?:page|layout)\.tsx$/u.test(file));
  const opensOnCream: string[] = [];
  for (const file of files) {
    const source = await readFile(new URL(file.split("/").map(encodeURIComponent).join("/"), root), "utf8");
    const firstSection = /<section[^>]*className="([^"]*)"/u.exec(source)?.[1] ?? "";
    // `pt-28` is the room a page leaves under the fixed header.
    if (!firstSection.includes("bg-[var(--aura-ivory)]") || !/(?<![\w:-])pt-28(?![\w-])/u.test(firstSection)) continue;
    opensOnCream.push(file);
    assert.match(source, /<HeaderBand \/>/u, file);
  }
  assert.deepEqual(opensOnCream.sort(), [
    "account/layout.tsx",
    "cart/page.tsx",
    "find-your-scent/page.tsx",
    "order/[token]/page.tsx",
  ]);
});
