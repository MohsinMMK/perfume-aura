import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadListedWorkbookProducts } from "./listing-catalog";
import {
  countScentGuideOption,
  describeScentGuideQuery,
  emptyScentGuideQuery,
  parseScentGuideQuery,
  scentGuideHref,
  selectScentGuideProducts,
} from "./scent-guide-query";
import {
  pendingScentProfileSlugs,
  scentFamilies,
  scentProfileBySlug,
} from "./scent-profile";

describe("scent guide profiles", () => {
  const products = loadListedWorkbookProducts();

  it("tags or explicitly holds every listed product exactly once", () => {
    const accounted = [...Object.keys(scentProfileBySlug), ...pendingScentProfileSlugs];
    assert.equal(new Set(accounted).size, accounted.length);
    assert.deepEqual(
      [...accounted].sort(),
      products.map((product) => product.slug).sort(),
    );
  });

  it("tags only Inspired scents, each with one or two known families", () => {
    for (const product of products) {
      const profile = scentProfileBySlug[product.slug];
      if (product.collectionSlug !== "inspired") {
        assert.equal(profile, undefined, product.slug);
        continue;
      }
      if (!profile) continue;
      assert.ok(profile.families.length >= 1 && profile.families.length <= 2, product.slug);
      for (const family of profile.families) assert.ok(scentFamilies.includes(family));
    }
  });
});

describe("scent guide query", () => {
  const products = loadListedWorkbookProducts();

  it("parses known values, ignores unknown ones and round-trips the href", () => {
    const query = parseScentGuideQuery({ family: "woody", weather: "cool", moment: "dusk" });
    assert.deepEqual(query, { family: "woody", weather: "cool", moment: null });
    assert.equal(scentGuideHref(query), "/fragrance-guide?family=woody&weather=cool");
    assert.equal(scentGuideHref(emptyScentGuideQuery), "/fragrance-guide");
  });

  it("returns only tagged scents and puts family-led scents first", () => {
    const woody = selectScentGuideProducts(products, { ...emptyScentGuideQuery, family: "woody" });
    assert.ok(woody.length > 0);
    const leadFlags = woody.map((product) => scentProfileBySlug[product.slug]?.families[0] === "woody");
    assert.deepEqual(leadFlags, [...leadFlags].sort((a, b) => Number(b) - Number(a)));
    assert.equal(
      countScentGuideOption(products, emptyScentGuideQuery, "family", "woody"),
      woody.length,
    );
    for (const slug of pendingScentProfileSlugs) {
      assert.equal(woody.some((product) => product.slug === slug), false);
    }
  });

  it("narrows across axes and describes the selection", () => {
    const query = { family: "fresh", weather: "warm", moment: "day" } as const;
    for (const product of selectScentGuideProducts(products, query)) {
      const profile = scentProfileBySlug[product.slug];
      assert.ok(profile?.families.includes("fresh"));
      assert.ok(profile?.weather.includes("warm"));
      assert.ok(profile?.moments.includes("day"));
    }
    assert.equal(describeScentGuideQuery(query), "Fresh scents for warm weather and for daytime");
    assert.equal(describeScentGuideQuery(emptyScentGuideQuery), "Scents");
  });
});
