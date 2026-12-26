/**
 * "On website" in Ops against the storefront's own catalog reader, on a guarded
 * disposable loopback PostgreSQL database: one perfume per possible defect, and
 * both sides must agree on every one of them.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireDisposableTestDatabaseUrl } from "../../../packages/db/src/test-database-guard";

process.env.DATABASE_URL = requireDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL);

/** Held in a variable so Ops does not typecheck the storefront. */
const STOREFRONT_CATALOG = "../../storefront/lib/public-catalog";
type StorefrontCatalog = { loadPublishedProducts: () => Promise<readonly { id: string }[]> };

type Database = typeof import("@perfume-aura/db");
type Publication = Partial<Database["productPublications"]["$inferInsert"]>;
type Media = Partial<Database["productMedia"]["$inferInsert"]>;
type Price = Partial<Database["variantPrices"]["$inferInsert"]>;
type Size = { sizeMl: number; status?: "active" | "archived"; onHand?: number; costCents?: number; retailCents?: number; price?: Price | null };
type Seed = {
  status?: "active" | "archived";
  publication?: Publication | null;
  media?: Media | null;
  sizes?: Size[];
};

const approval = { at: new Date(), reference: "ok" };

describe("Website state of a perfume", { concurrency: false }, () => {
  let database: Database;
  let website: typeof import("./commerce-website-state");
  let storefront: StorefrontCatalog;
  const tag = `Web${randomUUID().slice(0, 8)}`;

  before(async () => {
    ({ database } = await import("./test-database"));
    website = await import("./commerce-website-state");
    storefront = await import(STOREFRONT_CATALOG) as StorefrontCatalog;
  });
  after(async () => {
    await database.pool.end();
  });

  async function seed(name: string, input: Seed = {}): Promise<string> {
    const { db, productMedia, productPublications, products, productVariants, variantPrices } = database;
    const slug = `${tag}-${name}`.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
    const [product] = await db.insert(products).values({ name: `${tag} ${name}`, slug, status: input.status ?? "active" }).returning({ id: products.id });
    assert.ok(product);
    if (input.publication !== null) {
      await db.insert(productPublications).values({
        productId: product.id, publicName: `${tag} ${name}`, publicSlug: slug, scentFamily: "Woody", audience: "Everyone",
        season: "Winter", concentration: "Parfum", topNotes: ["Bergamot"], heartNotes: ["Rose"], baseNotes: ["Oud"],
        intensity: "Bold", occasion: "Evening", longevityGuidance: "Varies", sillage: "Moderate", ingredients: "Alcohol",
        usageInstructions: "Spray", shortDescription: "Short", longDescription: "Long", seoTitle: "Title", seoDescription: "Text",
        status: "published", publishedAt: approval.at,
        legalApprovedAt: approval.at, legalApprovalReference: approval.reference,
        contentApprovedAt: approval.at, contentApprovalReference: approval.reference,
        mediaApprovedAt: approval.at, mediaApprovalReference: approval.reference,
        ...input.publication,
      });
    }
    if (input.media !== null) {
      await db.insert(productMedia).values({
        productId: product.id, kind: "pack", position: 0, storageKey: "/images/bottle-50ml.webp", altText: "Bottle",
        width: 800, height: 800, approvedAt: approval.at, approvalReference: approval.reference, ...input.media,
      });
    }
    for (const size of input.sizes ?? [{ sizeMl: 50 }]) {
      const retailCents = size.retailCents ?? 120_000;
      const [variant] = await db.insert(productVariants).values({
        productId: product.id, sku: `${slug}-${size.sizeMl}`, sizeMl: size.sizeMl, status: size.status ?? "active",
        quantityOnHand: size.onHand ?? 5, costCents: size.costCents ?? 40_000, retailCents,
      }).returning({ id: productVariants.id });
      assert.ok(variant);
      if (size.price !== null) {
        await db.insert(variantPrices).values({
          variantId: variant.id, amountMinor: retailCents, active: true,
          approvedAt: approval.at, approvalReference: approval.reference, ...size.price,
        });
      }
    }
    return product.id;
  }

  it("agrees with the storefront on every perfume, and always says why one is hidden", async () => {
    const draft: Publication = { status: "approved", publishedAt: null };
    const cases: Record<string, [seed: Seed, state: string, missing: string[]]> = {
      complete: [{}, "on_website", []],
      "sold out": [{ sizes: [{ sizeMl: 50, onHand: 0 }] }, "on_website", []],
      "one size of two": [{ sizes: [{ sizeMl: 50 }, { sizeMl: 100, price: null }] }, "on_website", []],
      "plain photo name": [{ media: { storageKey: "bottles/one.WEBP" } }, "on_website", []],
      archived: [{ status: "archived" }, "needs_work", ["Perfume is archived"]],
      blocked: [{ publication: { status: "blocked" } }, "needs_work", ["Marked as blocked"]],
      "no page": [{ publication: null }, "needs_work", ["Needs website text (19 fields empty)"]],
      "no family": [{ publication: { scentFamily: null } }, "needs_work", ["Needs scent family"]],
      "no notes": [{ publication: { topNotes: null } }, "needs_work", ["Needs top notes"]],
      "no legal yes": [{ publication: { legalApprovedAt: null } }, "needs_work", ["Needs your approval again"]],
      "no photo": [{ media: null }, "needs_work", ["Needs a photo"]],
      "photo elsewhere": [{ media: { storageKey: "//evil.example/a.webp" } }, "needs_work", ["The photo cannot be shown; choose it again"]],
      "photo not approved": [{ media: { approvedAt: null } }, "needs_work", ["The photo needs your approval"]],
      "second photo only": [{ media: { position: 1 } }, "needs_work", ["Needs a photo"]],
      "no size": [{ sizes: [] }, "needs_work", ["Needs a size"]],
      "archived size": [{ sizes: [{ sizeMl: 50, status: "archived" }] }, "needs_work", ["Needs a size"]],
      "other size": [{ sizes: [{ sizeMl: 12 }] }, "needs_work", ["Needs a 30, 50, 100 or 105 ml size"]],
      "no price": [{ sizes: [{ sizeMl: 50, price: null }] }, "needs_work", ["1 size needs a price"]],
      "price not approved": [{ sizes: [{ sizeMl: 50, price: { approvedAt: null } }] }, "needs_work", ["1 size needs a price"]],
      "not for sale": [{ sizes: [{ sizeMl: 50, price: { active: false } }] }, "needs_work", ["1 size is not for sale"]],
      ready: [{ publication: draft }, "ready", []],
      "ready but photo": [{ publication: draft, media: null }, "needs_work", ["Needs a photo"]],
      "two sizes short": [{ publication: draft, sizes: [{ sizeMl: 50, price: null }, { sizeMl: 100, onHand: 0 }] }, "needs_work", ["2 sizes need a price or stock"]],
      "no cost": [{ publication: draft, sizes: [{ sizeMl: 50, costCents: 0 }] }, "needs_work", ["1 size needs a cost"]],
    };
    const ids = new Map<string, string>();
    for (const [name, [input]] of Object.entries(cases)) ids.set(name, await seed(name, input));

    const states = await website.readWebsiteStates([...ids.values()]);
    const shown = new Set((await storefront.loadPublishedProducts()).map((product) => product.id));
    for (const [name, [, state, missing]] of Object.entries(cases)) {
      const id = ids.get(name)!;
      const actual = states.get(id);
      assert.ok(actual, name);
      assert.deepEqual([actual.state, actual.missing], [state, missing], name);
      assert.equal(actual.state === "on_website", shown.has(id), `${name}: Ops and the storefront disagree`);
      assert.equal(actual.missing.length === 0, actual.state !== "needs_work", name);
    }
  });

  it("counts exactly the rows each tab lists, without archived perfumes", async () => {
    const list = (state?: "on_website" | "ready" | "needs_work", search = tag) => website.readWebsitePerfumes({ search, state, page: 1 });
    const [all, shown, ready, work] = await Promise.all([list(), list("on_website"), list("ready"), list("needs_work")]);
    assert.equal(all.total, shown.total + ready.total + work.total);
    assert.deepEqual([shown.total, ready.total], [4, 1]);
    assert.equal(shown.items.length, 4);
    assert.ok(all.items.every((item) => !item.name.endsWith(" archived")));
    const everything = await website.readWebsiteStateCounts();
    for (const state of website.WEBSITE_STATES) assert.equal(everything[state], (await list(state, "")).total, state);
    assert.equal((await list(undefined, "100%_nothing")).total, 0, "% and _ are read as typed");
    assert.equal((await list(undefined, `${tag} sold`)).total, 1);
  });

  it("returns nothing for no ids and for an unknown perfume", async () => {
    assert.equal((await website.readWebsiteStates([])).size, 0);
    assert.equal(await website.readWebsiteState(randomUUID()), null);
  });
});
