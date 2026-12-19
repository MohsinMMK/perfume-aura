import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadListedWorkbookProducts } from "./listing-catalog";
import {
  groupProductsByScentAudience,
  pendingScentAudienceSlugs,
  scentAudienceBySlug,
} from "./scent-audience";

describe("scent audience grouping", () => {
  const slugs = loadListedWorkbookProducts().map((product) => product.slug);

  it("classifies or explicitly holds every listed product exactly once", () => {
    const classified = Object.keys(scentAudienceBySlug);
    const accounted = [...classified, ...pendingScentAudienceSlugs];
    assert.equal(new Set(accounted).size, accounted.length);
    assert.deepEqual([...accounted].sort(), [...slugs].sort());
  });

  it("keeps every Signature and Unknown scent pending an owner decision", () => {
    for (const product of loadListedWorkbookProducts()) {
      if (product.collectionSlug !== "inspired") {
        assert.equal(scentAudienceBySlug[product.slug], undefined);
      }
    }
  });

  it("groups only classified products into the three rows", () => {
    const groups = groupProductsByScentAudience(loadListedWorkbookProducts());
    const total = groups.men.length + groups.women.length + groups.unisex.length;
    assert.equal(total, Object.keys(scentAudienceBySlug).length);
  });
});
