import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";

// `outline-none` also silences `outline-2`, and the shared controls set it. A
// control that uses it, or that removes the shared ring, has no visible focus
// without `outline-solid`.
it("never silences the focus outline without a solid one in its place", async () => {
  for (const folder of ["../components/", "../app/"]) {
    const root = new URL(folder, import.meta.url);
    const files = (await readdir(root, { recursive: true })).filter((file) => /\.tsx?$/u.test(file));
    assert.ok(files.length > 0);
    for (const file of files) {
      const source = await readFile(new URL(file.split("/").map(encodeURIComponent).join("/"), root), "utf8");
      for (const [classes] of source.matchAll(/"[^"\n]*"|`[^`]*`/gu)) {
        const silenced = classes.includes("focus-visible:ring-0")
          || (/(?<![\w:-])outline-none/u.test(classes) && classes.includes("focus-visible:outline-2"));
        if (!silenced || classes.includes("${focusClass}")) continue;
        assert.match(classes, /focus-visible:outline-solid/u, file);
      }
    }
  }
});
