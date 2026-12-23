import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { readPreviewCart, setPreviewCartLine } from "./cart-store";
import { isOpsPricesEnabled } from "./catalog-policy";
import { loadListedWorkbookProducts } from "./listing-catalog";
import { lowestPrice } from "./money";
import { applyOpsPrices, createOpsPriceReader, type OpsPrices } from "./ops-prices";

const prices = (amountMinor: number): OpsPrices => new Map([["main_list:1:30", amountMinor]]);

function harness(timeoutMs = 1_000) {
  const state = {
    clock: 0,
    reads: 0,
    logs: [] as string[],
    answer: async (): Promise<OpsPrices> => prices(100),
  };
  const read = createOpsPriceReader({
    read: () => {
      state.reads += 1;
      return state.answer();
    },
    now: () => state.clock,
    log: (message, details) => state.logs.push(`${message} ${JSON.stringify(details)}`),
    timeoutMs,
  });
  return { state, read };
}

/** Loads the catalog in a fresh process, so an import of the database client shows. */
function loadCatalogInNewProcess(environment: Readonly<Record<string, string | undefined>>) {
  const inherited = { ...process.env };
  for (const name of ["DATABASE_URL", "NODE_ENV", "STOREFRONT_PUBLIC_RELEASE", "STOREFRONT_PREVIEW_CATALOG", "STOREFRONT_OPS_PRICES", "NODE_TEST_CONTEXT"]) {
    delete inherited[name];
  }
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", `
    const catalog = await import("./lib/catalog.ts");
    const out = {
      products: await catalog.getStorefrontProducts(),
      featured: await catalog.getFeaturedProducts(),
      inspired: await catalog.getStorefrontCollection("inspired"),
    };
    process.stdout.write(JSON.stringify(out));
  `], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...inherited, ...environment } as NodeJS.ProcessEnv,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr);
  return { out: JSON.parse(result.stdout), stderr: result.stderr };
}

describe("Ops price switch", () => {
  it("is on only for exactly true, and never in the public release", () => {
    for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
      assert.equal(isOpsPricesEnabled({ STOREFRONT_OPS_PRICES: value }), false);
    }
    assert.equal(isOpsPricesEnabled({ STOREFRONT_OPS_PRICES: "true" }), true);
    assert.equal(isOpsPricesEnabled({ STOREFRONT_OPS_PRICES: "true", STOREFRONT_PUBLIC_RELEASE: "true" }), false);
  });

  it("off gives the file listing and never loads the database client", () => {
    const listed = JSON.parse(JSON.stringify(loadListedWorkbookProducts(false)));
    for (const environment of [{}, { STOREFRONT_OPS_PRICES: "false" }]) {
      const { out, stderr } = loadCatalogInNewProcess(environment);
      assert.deepEqual(out.products, listed);
      assert.deepEqual(out.featured.map((product: { slug: string }) => product.slug), ["regent-noir", "inspired-by-bvlgari-tygar"]);
      assert.equal(out.inspired.products.length, 79);
      assert.equal(stderr, "");
    }
  });

  it("on without a database still answers, with no file price and one safe log", () => {
    const { out, stderr } = loadCatalogInNewProcess({
      STOREFRONT_OPS_PRICES: "true",
      STOREFRONT_PREVIEW_CATALOG: "true",
      DATABASE_URL: "postgresql://secret-role:secret-word@127.0.0.1:1/secret_name",
    });
    assert.equal(out.products.length, 114);
    assert.equal(out.featured.length, 2);
    for (const product of [...out.products, ...out.featured, ...out.inspired.products]) {
      for (const variant of product.variants) {
        assert.equal(variant.price, null);
        assert.equal(variant.purchasable, false);
      }
    }
    assert.equal(stderr.match(/\[storefront prices\]/gu)?.length, 1);
    assert.match(stderr, /ECONNREFUSED/u);
    assert.doesNotMatch(stderr, /secret|127\.0\.0\.1/u);
  });

  it("on without DATABASE_URL loads the client and still answers", () => {
    const { out, stderr } = loadCatalogInNewProcess({ STOREFRONT_OPS_PRICES: "true" });
    assert.equal(out.products.length, 114);
    // Proves that the off case above would have shown this import.
    assert.match(stderr, /\[@perfume-aura\/db\] DATABASE_URL is not set/u);
  });
});

describe("Ops price reader", () => {
  it("asks once per call and never reuses a good answer", async () => {
    const { state, read } = harness();
    assert.deepEqual(await read(), prices(100));
    state.answer = async () => prices(200);
    assert.deepEqual(await read(), prices(200));
    assert.equal(state.reads, 2);
    assert.deepEqual(state.logs, []);
  });

  it("gives no prices when the first read fails", async () => {
    const { state, read } = harness();
    state.answer = async () => { throw new Error("down"); };
    assert.equal((await read()).size, 0);
  });

  it("uses the last good prices, pauses, retries once at a time, then recovers", async () => {
    const { state, read } = harness();
    await read();
    state.answer = async () => {
      throw Object.assign(new Error("connect 10.0.0.9:6432 role storefront_runtime"), { code: "ECONNREFUSED" });
    };
    assert.deepEqual(await read(), prices(100));
    await Promise.all(Array.from({ length: 20 }, read));
    assert.equal(state.reads, 2, "no reads during the pause");
    assert.equal(state.logs.length, 1);
    assert.match(state.logs[0], /ECONNREFUSED/u);
    assert.doesNotMatch(state.logs[0], /10\.0\.0\.9|6432|storefront_runtime/u);

    state.clock = 10_000;
    const answers = await Promise.all(Array.from({ length: 20 }, read));
    assert.equal(state.reads, 3, "one retry for twenty requests");
    assert.ok(answers.every((answer) => answer.get("main_list:1:30") === 100));

    state.clock = 20_000;
    state.answer = async () => prices(300);
    assert.deepEqual(await read(), prices(300));
    assert.deepEqual(await read(), prices(300));
    assert.equal(state.reads, 5, "every request reads again after recovery");
  });

  it("logs once when many requests fail together", async () => {
    const { state, read } = harness();
    state.answer = async () => { throw new Error("down"); };
    await Promise.all(Array.from({ length: 20 }, read));
    assert.equal(state.logs.length, 1);
  });

  it("does not wait for a slow database", async () => {
    const { state, read } = harness(20);
    await read();
    state.answer = () => new Promise(() => undefined);
    assert.deepEqual(await read(), prices(100));
    assert.match(state.logs[0], /TimeoutError/u);
  });

  it("does not let an older slow answer replace a newer one", async () => {
    const { state, read } = harness();
    let finishOld: (value: OpsPrices) => void = () => undefined;
    state.answer = () => new Promise((resolve) => { finishOld = resolve; });
    const old = read();
    state.answer = async () => prices(200);
    await read();
    finishOld(prices(100));
    await old;
    state.answer = async () => { throw new Error("down"); };
    assert.deepEqual(await read(), prices(200));
  });

  it("treats no prices at all as a setup problem, without older prices", async () => {
    const { state, read } = harness();
    await read();
    state.answer = async () => new Map();
    assert.equal((await read()).size, 0);
    assert.equal((await read()).size, 0);
    assert.equal(state.reads, 3, "an empty answer is not a failure");
    assert.equal(state.logs.length, 1);
    assert.match(state.logs[0], /no listed size has a price/u);
  });
});

describe("Ops prices on the listing", () => {
  it("replaces every price and never keeps one from the file", () => {
    const products = applyOpsPrices(loadListedWorkbookProducts(true), prices(51_000), true);
    const priced = products.flatMap((product) => product.variants).filter((variant) => variant.price);
    assert.deepEqual(priced, [{
      id: "main_list:1:30", sku: null, sizeMl: 30, price: { currency: "INR", amountMinor: 51_000 }, purchasable: true,
    }]);
    assert.ok(products.flatMap((product) => product.variants).every((variant) => variant.purchasable === (variant.price !== null)));
    assert.ok(applyOpsPrices(products, prices(51_000), false).every((product) => product.variants.every((variant) => !variant.purchasable)));
  });

  it("finds the lowest known price", () => {
    const inr = (amountMinor: number) => ({ currency: "INR", amountMinor }) as const;
    assert.equal(lowestPrice([]), null);
    assert.equal(lowestPrice([null, null]), null);
    assert.deepEqual(lowestPrice([null, inr(900), inr(500), null, inr(700)]), inr(500));
  });

  it("reprices saved preview cart lines and hides one without a price", () => {
    const token = "ops-price-cart";
    const line = { productSlug: "a", productName: "A", image: "/a.webp", sizeMl: 30, unitPrice: { currency: "INR", amountMinor: 100 } } as const;
    setPreviewCartLine(token, { ...line, variantId: "a" }, 2);
    setPreviewCartLine(token, { ...line, variantId: "b" }, 1);
    const cart = readPreviewCart(token, (id) => id === "a" ? { currency: "INR", amountMinor: 250 } : null);
    assert.deepEqual(cart.lines.map((item) => [item.variantId, item.unitPrice.amountMinor]), [["a", 250]]);
    assert.equal(cart.subtotal.amountMinor, 500);
    assert.equal(cart.quantity, 2);
    assert.equal(readPreviewCart(token).subtotal.amountMinor, 300);
  });
});
