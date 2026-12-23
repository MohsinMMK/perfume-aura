import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";

// The shared controls set `outline-none`, which also silences `outline-2`. A
// control that removes their ring has no visible focus without `outline-solid`.
it("never removes the focus ring without a solid outline in its place", async () => {
  for (const folder of ["../components/", "../app/"]) {
    const root = new URL(folder, import.meta.url);
    const files = (await readdir(root, { recursive: true })).filter((file) => /\.tsx?$/u.test(file));
    assert.ok(files.length > 0);
    for (const file of files) {
      const source = await readFile(new URL(file.split("/").map(encodeURIComponent).join("/"), root), "utf8");
      for (const [classes] of source.matchAll(/"[^"\n]*"|`[^`]*`/gu)) {
        if (!classes.includes("focus-visible:ring-0") || classes.includes("${focusClass}")) continue;
        assert.match(classes, /focus-visible:outline-solid/u, file);
      }
    }
  }
});
