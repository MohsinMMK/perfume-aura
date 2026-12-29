import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { inspiredNotesBySlug, pendingInspiredNoteSlugs } from "./inspired-notes";
import { loadListedWorkbookProducts } from "./listing-catalog";
import {
  describeNotes,
  noteFamily,
  noteGroupArt,
  resolveProductScent,
  selectRelatedProducts,
} from "./product-scent";

const products = loadListedWorkbookProducts();
const inspired = products.filter((product) => product.collectionSlug === "inspired");
const bySlug = (slug: string) => {
  const product = products.find((candidate) => candidate.slug === slug);
  assert.ok(product, slug);
  return product;
};

describe("inspired scent notes", () => {
  it("records or explicitly holds every Inspired scent exactly once", () => {
    const accounted = [...Object.keys(inspiredNotesBySlug), ...pendingInspiredNoteSlugs];
    assert.equal(new Set(accounted).size, accounted.length);
    assert.deepEqual([...accounted].sort(), inspired.map((product) => product.slug).sort());
  });

  it("shows only clean note names that the evidence file supports", async () => {
    const evidence = JSON.parse(await readFile(
      new URL("../../../data/catalog/inspired-notes-evidence.json", import.meta.url),
      "utf8",
    )) as Readonly<{
      slug: string;
      source: string;
      top: readonly string[];
      heart: readonly string[];
      base: readonly string[];
      key: readonly string[];
    }>[];
    for (const [slug, record] of Object.entries(inspiredNotesBySlug)) {
      const rows = evidence.filter((row) => row.slug === slug);
      assert.equal(rows.length, 1, `${slug} must follow one version`);
      const [row] = rows;
      assert.ok(row);
      // Fragrance databases do not allow business use of their notes.
      assert.match(row.source, /^https?:\/\//u, slug);
      assert.doesNotMatch(row.source, /fragrantica|parfumo|basenotes|wikiparfum/u, slug);
      const supported = [row.top, row.heart, row.base, row.key].flat();
      const stages = [record.top, record.heart, record.base, record.key ?? []];
      assert.ok(stages.flat().length > 0, slug);
      assert.ok(record.version.length > 0, slug);
      for (const stage of stages) {
        assert.equal(new Set(stage).size, stage.length, slug);
        assert.ok(stage.length <= 6, slug);
      }
      for (const note of stages.flat()) {
        assert.ok(supported.includes(note), `${slug}: ${note} has no evidence`);
        assert.match(note, /^\p{Lu}[\p{L} -]*$/u, `${slug}: ${note}`);
        assert.ok(noteFamily(note), `${slug}: no colour for ${note}`);
      }
    }
  });

  it("states nothing for Signature and Unknown scents", () => {
    for (const product of products) {
      if (product.collectionSlug === "inspired") continue;
      assert.equal(resolveProductScent(product), null, product.slug);
    }
  });

  it("names the reference and its version with the notes", () => {
    const scent = resolveProductScent(bySlug("inspired-by-creed-aventus"));
    assert.ok(scent?.reference?.version);
    assert.equal(scent.reference.name, "Creed Aventus");
    assert.deepEqual(scent.groups.map((group) => group.stage), ["top", "heart", "base"]);
    assert.match(describeNotes(scent) ?? "", /^Creed Aventus opens with .+, moves into .+ and settles on .+\.$/u);
  });

  it("uses a published product's own record instead of the reference", () => {
    const scent = resolveProductScent({
      ...bySlug("inspired-by-creed-aventus"),
      publicationState: "published",
      family: "Woody",
      occasion: "Evening",
      audience: "Everyone",
      season: "Winter",
      notes: { top: ["Lemon"], heart: [], base: ["Virginia cedar"] },
    });
    assert.equal(scent?.reference, null);
    assert.equal(scent?.family, "Woody");
    assert.ok(scent);
    assert.equal(describeNotes(scent), "It opens with lemon and settles on Virginia cedar.");
  });

  it("shows ingredient art only for an ingredient in the notes", () => {
    assert.equal(noteGroupArt(["Pink pepper", "Vanilla"]), "/images/ingredient-vanilla.webp");
    assert.equal(noteGroupArt(["Pink pepper", "Cloud accord"]), null);
  });

  it("suggests three other scents and prefers the same families", () => {
    for (const product of products) {
      const related = selectRelatedProducts(product, products);
      assert.equal(new Set(related.map((item) => item.slug)).size, 3);
      assert.ok(related.every((item) => item.slug !== product.slug));
    }
    const [first] = selectRelatedProducts(bySlug("inspired-by-tom-ford-oud-wood"), products);
    assert.equal(resolveProductScent(first!)?.family?.includes("Woody"), true);
  });

  it("keeps one shared server section on the page", async () => {
    const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
    const [page, section] = await Promise.all([
      read("../app/products/[slug]/page.tsx"),
      read("../components/product-scent-notes.tsx"),
    ]);
    assert.doesNotMatch(section, /"use client"/u);
    assert.match(page, /\{scent \? <ProductScentNotes scent=\{scent\} \/> : null\}/u);
    assert.match(section, /not connected with that brand/u);
    assert.doesNotMatch(`${page}${section}`, /inspired-notes/u);
  });
});
