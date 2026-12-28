/** Checkout address, totals and snapshot, against a guarded disposable loopback PostgreSQL database. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  checkoutSessions,
  commerceCartItems,
  commerceCarts,
  commerceOrderEvents,
  commerceOrders,
  commerceSettings,
  createProductSeries,
  createSupplyItem,
  db,
  eq,
  inArray,
  locations,
  paymentAttempts,
  pool,
  productMedia,
  productPublications,
  products,
  productVariants,
  receiveOilLot,
  receiveSupply,
  shippingServiceability,
  storefrontCustomerAddresses,
  storefrontUser,
  supplyItems,
  upsertSeriesSize,
  variantPrices,
} from "@perfume-aura/db";
import { NextRequest } from "next/server";
import { POST as changeCart } from "../app/api/cart/route";
import * as websiteCheckout from "./checkout";
import { lockCommerceForTest } from "./commerce-test-lock";
import * as websiteCustomerAddresses from "./customer-addresses";
import * as websiteDurableCart from "./durable-cart";
import { customerOrdersPageSize } from "./customer-orders";
import * as websiteCustomerOrders from "./customer-orders";
import type { DeliveryAddress } from "./delivery-address";
import { asStorefrontRole, actAsStorefrontRole } from "./storefront-role-test";

actAsStorefrontRole();
const { placeCheckoutOrder } = asStorefrontRole(websiteCheckout);
const { createCustomerAddress, listCustomerAddresses, updateCustomerAddress } = asStorefrontRole(websiteCustomerAddresses);
const { readDurableCart, setDurableCartLine } = asStorefrontRole(websiteDurableCart);
const { getCustomerOrder, listCustomerOrders } = asStorefrontRole(websiteCustomerOrders);

const integrationDatabaseUrl = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["127.0.0.1", "localhost", "::1"].includes(integrationDatabaseUrl.hostname));
assert.match(integrationDatabaseUrl.pathname, /^\/perfume_aura_phase\d{2}_[a-z0-9_]+$/);
assert.doesNotMatch(integrationDatabaseUrl.pathname, /(?:^|[_-])prod(?:uction)?(?:[_-]|$)/i);

const testEnvironment = {
  STOREFRONT_CUSTOMER_AUTH_ENABLED: "true",
  STOREFRONT_PUBLIC_RELEASE: "true",
  STOREFRONT_CHECKOUT_RELEASE_APPROVED: "true",
  CASHFREE_PAYMENT_TTL_MINUTES: "20",
  CASHFREE_ENV: "sandbox",
  CASHFREE_CLIENT_ID: "integration-client",
  CASHFREE_CLIENT_SECRET: "integration-secret",
};

// Not used by any other integration file.
const servedPin = "509901";
const unservedPin = "509902";
const otherStatePin = "590901";
const price = 45_000;

const address = {
  addressType: "work",
  recipientName: "A Customer",
  phone: "+919876543210",
  alternatePhone: "+919876543211",
  addressLine1: "Flat 4, Rose Residency",
  addressLine2: "Kondapur",
  landmark: "Opposite the park",
  city: "Hyderabad",
  stateCode: "TS",
  postalCode: servedPin,
} as const satisfies DeliveryAddress;

function typedAddress(postalCode: string = servedPin) {
  const { stateCode, ...typed } = { ...address, postalCode };
  assert.equal(stateCode, "TS");
  return typed;
}

describe("checkout delivery address", () => {
  const originalFetch = globalThis.fetch;
  const previousEnvironment = new Map<string, string | undefined>();
  const users: string[] = [];
  const cashfreeAmounts: number[] = [];
  let unlockCommerce: () => Promise<void>;
  let variantId: string;

  before(async () => {
    unlockCommerce = await lockCommerceForTest();
    for (const [name, value] of Object.entries(testEnvironment)) {
      previousEnvironment.set(name, process.env[name]);
      process.env[name] = value;
    }
    globalThis.fetch = async (_request, init) => {
      const body = JSON.parse(String(init?.body)) as { order_id: string; order_amount: number };
      cashfreeAmounts.push(body.order_amount);
      return Response.json({
        cf_order_id: `cf-${body.order_id}`,
        order_id: body.order_id,
        order_currency: "INR",
        order_amount: body.order_amount,
        order_status: "ACTIVE",
        payment_session_id: `session-${body.order_id}`,
      });
    };

    const settings = {
      flatShippingAmountMinor: 9_900,
      freeShippingThresholdMinor: 200_000,
      taxTreatment: "no_tax_collected_owner_approved",
      taxPolicyApproved: true,
      taxApprovalReference: "test",
      catalogLegalApproved: true,
      legalApprovalReference: "test",
      supportChannel: "support@perfumeaura.com",
      supportOperationsApproved: true,
      shippingPolicyApproved: true,
      returnsPolicyApproved: true,
      cancellationPolicyApproved: true,
      checkoutEnabled: true,
    } as const;
    await db.insert(commerceSettings).values({ id: "primary", ...settings })
      .onConflictDoUpdate({ target: commerceSettings.id, set: settings });
    await db.insert(shippingServiceability).values({
      postalCode: servedPin,
      stateCode: "TS",
      district: "Narayanpet",
      active: true,
      courier: "manual",
      deliveryMinBusinessDays: 2,
      deliveryMaxBusinessDays: 4,
    }).onConflictDoNothing();
    await db.insert(shippingServiceability).values({
      postalCode: otherStatePin, stateCode: "KA", district: "Belagavi", active: true, courier: "shiprocket",
      deliveryMinBusinessDays: 4, deliveryMaxBusinessDays: 8,
    }).onConflictDoNothing();
    await db.insert(locations).values({ code: "MAIN", name: "Main" }).onConflictDoNothing();

    variantId = (await sellableVariant()).variantId;
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await db.delete(shippingServiceability).where(inArray(shippingServiceability.postalCode, [servedPin, otherStatePin]));
    if (users.length) {
      // Orders are kept (they are history); park their attempts so the shared
      // reconciliation queue other test files count from never picks them up.
      const orders = await db.select({ id: commerceOrders.id }).from(commerceOrders)
        .where(inArray(commerceOrders.customerUserId, users));
      if (orders.length) {
        await db.update(paymentAttempts).set({ nextReconcileAt: new Date("2099-01-01T00:00:00.000Z") })
          .where(inArray(paymentAttempts.orderId, orders.map((order) => order.id)));
      }
    }
    await unlockCommerce();
    await pool.end();
  });

  async function sellableVariant(seriesId: string | null = null, quantityOnHand = 100) {
    const approvedAt = new Date();
    const suffix = randomUUID();
    const [product] = await db.insert(products)
      .values({ name: `Checkout test ${suffix}`, slug: `checkout-test-${suffix}`, seriesId, status: "active" })
      .returning({ id: products.id });
    assert.ok(product);
    const [variant] = await db.insert(productVariants).values({
      productId: product.id, sku: `CHK-${suffix}`, sizeMl: 50,
      costCents: 2_500, retailCents: price, quantityOnHand, status: "active",
    }).returning({ id: productVariants.id });
    assert.ok(variant);
    await db.insert(productPublications).values({
      productId: product.id, publicName: "Checkout test", publicSlug: `checkout-test-${suffix}`, status: "published",
      legalApprovedAt: approvedAt, legalApprovalReference: "test",
      contentApprovedAt: approvedAt, contentApprovalReference: "test",
      mediaApprovedAt: approvedAt, mediaApprovalReference: "test", publishedAt: approvedAt,
    });
    await db.insert(productMedia).values({
      productId: product.id, kind: "pack", storageKey: `test/${suffix}.webp`, altText: "Test pack",
      width: 100, height: 100, position: 0, approvedAt, approvalReference: "test",
    });
    await db.insert(variantPrices).values({
      variantId: variant.id, amountMinor: price, approvedAt, approvalReference: "test", active: true,
    });
    await receiveOilLot({ productId: product.id, kgBottles: 5, idempotencyKey: `oil-checkout-${suffix}` });
    return { productId: product.id, variantId: variant.id };
  }

  async function customer(): Promise<{ userId: string; email: string }> {
    const userId = `checkout-test-${randomUUID()}`;
    const email = `${userId}@example.invalid`;
    await db.insert(storefrontUser).values({ id: userId, name: "Checkout test", email, emailVerified: true });
    users.push(userId);
    return { userId, email };
  }

  async function cart(quantity: number, variantIds = [variantId]): Promise<string> {
    const token = randomUUID();
    const [row] = await db.insert(commerceCarts).values({
      tokenDigest: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 3_600_000),
    }).returning({ id: commerceCarts.id });
    assert.ok(row);
    await db.insert(commerceCartItems)
      .values(variantIds.map((id) => ({ cartId: row.id, variantId: id, quantity })));
    return token;
  }

  const request = (quantity: number, delivery: unknown, variantIds = [variantId]) => ({
    requestId: randomUUID(),
    cartLines: variantIds.map((id) => ({ variantId: id, quantity, amountMinor: price })),
    delivery,
  });

  async function storedOrder(orderNumber: string) {
    const [order] = await db.select().from(commerceOrders).where(eq(commerceOrders.orderNumber, orderNumber));
    assert.ok(order);
    return order;
  }

  async function ordersOf(userId: string): Promise<number> {
    return (await db.select({ id: commerceOrders.id }).from(commerceOrders)
      .where(eq(commerceOrders.customerUserId, userId))).length;
  }

  it("ships to the saved address and keeps the whole of it on the order", async () => {
    const shopper = await customer();
    const saved = await createCustomerAddress(shopper.userId, address);
    const token = await cart(1);
    const input = request(1, { kind: "saved", addressId: saved.id, updatedAt: saved.updatedAt });
    const placed = await placeCheckoutOrder(input, token, shopper);
    const order = await storedOrder(placed.orderNumber);
    const snapshot = {
      recipientName: "A Customer",
      phone: "+919876543210",
      alternatePhone: "+919876543211",
      addressLine1: "Flat 4, Rose Residency",
      addressLine2: "Kondapur",
      landmark: "Opposite the park",
      city: "Hyderabad",
      state: "Telangana",
      stateCode: "TS",
      postalCode: servedPin,
      country: "IN",
      taxTreatment: "no_tax_collected_owner_approved",
      availableCouriers: ["Own rider"],
      deliveryEstimateBusinessDays: { minimum: 2, maximum: 4 },
    };
    assert.deepEqual(order.shippingAddressSnapshot, snapshot);
    assert.deepEqual(
      [order.subtotalAmountMinor, order.shippingAmountMinor, order.totalAmountMinor],
      [45_000, 9_900, 54_900],
    );
    assert.equal(cashfreeAmounts.at(-1), 549);

    // Double submit returns the same payment, and a later edit leaves the order alone.
    assert.deepEqual(await placeCheckoutOrder(input, token, shopper), placed);
    await updateCustomerAddress(shopper.userId, saved.id, { ...address, city: "Warangal", landmark: null });
    assert.deepEqual((await storedOrder(placed.orderNumber)).shippingAddressSnapshot, snapshot);
    assert.equal(await ordersOf(shopper.userId), 1);
  });

  it("delivers free from ₹2,000 and saves a new address only when asked", async () => {
    for (const saveAddress of [true, false]) {
      const shopper = await customer();
      const placed = await placeCheckoutOrder(
        request(5, { kind: "new", address: typedAddress(), saveAddress }), await cart(5), shopper,
      );
      const order = await storedOrder(placed.orderNumber);
      assert.deepEqual([order.shippingAmountMinor, order.totalAmountMinor], [0, 225_000]);
      assert.equal((await listCustomerAddresses(shopper.userId)).length, saveAddress ? 1 : 0);
    }
  });

  it("ships to another state, naming it from the PIN list and not from the browser", async () => {
    const shopper = await customer();
    const placed = await placeCheckoutOrder(
      request(1, { kind: "new", address: { ...typedAddress(otherStatePin), stateCode: "TS" }, saveAddress: true }), await cart(1), shopper,
    );
    const snapshot = (await storedOrder(placed.orderNumber)).shippingAddressSnapshot as Record<string, unknown>;
    assert.deepEqual([snapshot.state, snapshot.stateCode, snapshot.availableCouriers], ["Karnataka", "KA", ["Shiprocket"]]);
    assert.deepEqual((await listCustomerAddresses(shopper.userId)).map((saved) => saved.stateCode), ["KA"]);
  });

  it("takes the order when the address book is already full", async () => {
    const shopper = await customer();
    for (let index = 0; index < 10; index += 1) {
      await createCustomerAddress(shopper.userId, { ...address, addressLine1: `House ${index}, Rose Lane` });
    }
    await placeCheckoutOrder(
      request(1, { kind: "new", address: typedAddress(), saveAddress: true }), await cart(1), shopper,
    );
    assert.equal(await ordersOf(shopper.userId), 1);
    assert.equal((await listCustomerAddresses(shopper.userId)).length, 10);
  });

  it("holds bottles for at most three unpaid checkouts of one customer", async () => {
    const shopper = await customer();
    const start = async () => placeCheckoutOrder(request(1, { kind: "new", address: typedAddress() }), await cart(1), shopper);
    // Together, so the limit is proven against a race and not only in turn.
    const results = await Promise.allSettled([start(), start(), start(), start()]);
    const refused = results.filter((result) => result.status === "rejected");
    assert.equal(refused.length, 1);
    assert.equal((refused[0]?.reason as { code?: string }).code, "CHECKOUT_IN_PROGRESS");
    assert.equal(await ordersOf(shopper.userId), 3);
  });

  it("refuses another customer's address and one edited since it was shown", async () => {
    const [owner, shopper] = [await customer(), await customer()];
    const others = await createCustomerAddress(owner.userId, address);
    const own = await createCustomerAddress(shopper.userId, address);
    await updateCustomerAddress(shopper.userId, own.id, { ...address, city: "Warangal" });
    const token = await cart(1);
    for (const saved of [others, own]) {
      await assert.rejects(
        placeCheckoutOrder(
          request(1, { kind: "saved", addressId: saved.id, updatedAt: saved.updatedAt }), token, shopper,
        ),
        { code: "ADDRESS_UNAVAILABLE" },
      );
    }
    assert.equal(await ordersOf(shopper.userId), 0);
  });

  it("refuses a PIN outside the delivery area and an address whose state is not its PIN's, before any order or payment", async () => {
    const shopper = await customer();
    const paymentsBefore = cashfreeAmounts.length;
    const [otherState] = await db.insert(storefrontCustomerAddresses)
      .values({ ...address, userId: shopper.userId, stateCode: "KA", isDefault: true })
      .returning({ id: storefrontCustomerAddresses.id, updatedAt: storefrontCustomerAddresses.updatedAt });
    assert.ok(otherState);
    const token = await cart(1);
    for (const delivery of [
      { kind: "new", address: typedAddress(unservedPin), saveAddress: true },
      { kind: "saved", addressId: otherState.id, updatedAt: otherState.updatedAt.toISOString() },
    ]) {
      await assert.rejects(placeCheckoutOrder(request(1, delivery), token, shopper), { code: "PIN_NOT_SERVICEABLE" });
    }
    assert.equal(await ordersOf(shopper.userId), 0);
    assert.equal(cashfreeAmounts.length, paymentsBefore);
    assert.equal((await listCustomerAddresses(shopper.userId)).length, 1);
    const sessions = await db.select({ id: checkoutSessions.id }).from(checkoutSessions)
      .where(eq(checkoutSessions.email, shopper.email));
    assert.equal(sessions.length, 0);
  });

  it("shows the order's shipment steps to its customer only", async () => {
    const [shopper, stranger] = [await customer(), await customer()];
    const placed = await placeCheckoutOrder(
      request(1, { kind: "new", address: typedAddress() }), await cart(1), shopper,
    );
    const order = await storedOrder(placed.orderNumber);
    await db.insert(commerceOrderEvents).values(["packed", "shipped", "out_for_delivery"].map((eventType, index) => ({
      orderId: order.id,
      eventType,
      idempotencyKey: `${eventType}:${order.id}`,
      createdAt: new Date(Date.now() + (index + 1) * 60_000),
    })));
    const shown = await getCustomerOrder(shopper.userId, placed.orderNumber);
    assert.deepEqual(
      shown?.timeline.map((entry) => entry.label),
      ["Order placed", "Packed", "Shipped", "Out for delivery"],
    );
    assert.equal(await getCustomerOrder(stranger.userId, placed.orderNumber), null);
    assert.equal(shown?.paymentStep.kind, "payable");

    const listed = await listCustomerOrders(shopper.userId);
    assert.equal(listed.total, 1);
    assert.deepEqual(listed.orders.map((row) => [row.orderNumber, row.statusLabel, row.items.length]), [
      [placed.orderNumber, "Awaiting payment", 1],
    ]);
    assert.equal((await listCustomerOrders(stranger.userId)).total, 0);
  });

  it("sells bottles still to be made, and asks for a smaller cart when two lines need the last bottle", async () => {
    const suffix = randomUUID();
    const [base] = await db.select({ id: supplyItems.id }).from(supplyItems).where(eq(supplyItems.kind, "base"));
    assert.ok(base);
    await receiveSupply({ supplyId: base.id, quantity: 1_000, idempotencyKey: `base-${suffix}` });
    const { supplyId: bottleId } = await createSupplyItem({
      kind: "bottle", name: `Checkout bottle ${suffix}`, sizeMl: 50, reorderLevel: 0,
    });
    await receiveSupply({ supplyId: bottleId, quantity: 1, idempotencyKey: `bottle-${suffix}` });
    const { seriesId } = await createProductSeries({
      name: `Checkout ${suffix}`, slug: `checkout-${suffix}`, oilConcentrationPercent: 30, oilReorderLevelMl: 0,
    });
    await upsertSeriesSize({
      actorUserId: null,
      seriesId, sizeMl: 50, defaultRetailCents: price, bottleSupplyId: bottleId, boxSupplyId: null, isActive: true,
    });
    const variantIds = [
      (await sellableVariant(seriesId, 0)).variantId,
      (await sellableVariant(seriesId, 0)).variantId,
    ];
    const heldBottles = async () => (await db.select({ held: supplyItems.reservedQuantity }).from(supplyItems)
      .where(eq(supplyItems.id, bottleId)))[0]?.held;

    const shopper = await customer();
    const delivery = { kind: "new", address: typedAddress() };
    const paymentsBefore = cashfreeAmounts.length;
    const token = await cart(1, variantIds);
    await assert.rejects(
      placeCheckoutOrder(request(1, delivery, variantIds), token, shopper),
      { code: "CART_CHANGED", message: /have enough left for everything in your cart/ },
    );
    assert.equal(cashfreeAmounts.length, paymentsBefore);
    assert.equal(await heldBottles(), 0);

    // The same cart is open again: take one line out and the other sells.
    const kept = await setDurableCartLine(token, variantIds[1]!, 0);
    assert.deepEqual(kept.lines.map((line) => line.variantId), [variantIds[0]]);
    await placeCheckoutOrder(request(1, delivery, [variantIds[0]!]), token, shopper);
    assert.equal(cashfreeAmounts.length, paymentsBefore + 1);
    assert.equal(await heldBottles(), 1);
    await assert.rejects(setDurableCartLine(randomUUID(), variantIds[1]!, 1), /This size is sold out/);
  });

  it("tells the shopper which saved items cannot be bought, and never how many are left", async () => {
    const [few, none, withdrawn] = [
      await sellableVariant(null, 2), await sellableVariant(null, 0), await sellableVariant(),
    ];
    const token = await cart(3, [variantId, few.variantId, none.variantId, withdrawn.variantId]);
    await db.update(productPublications).set({ status: "withdrawn" })
      .where(eq(productPublications.productId, withdrawn.productId));

    const read = await readDurableCart(token);
    assert.deepEqual(read.lines.map((line) => line.variantId), [variantId]);
    assert.equal(read.quantity, 3);
    assert.equal(read.subtotal.amountMinor, price * 3);
    assert.deepEqual(
      new Map(read.unavailable?.map((line) => [line.variantId, line])),
      new Map([
        [few.variantId, { variantId: few.variantId, productName: "Checkout test", sizeMl: 50, quantity: 3, reason: "fewer_left" }],
        [none.variantId, { variantId: none.variantId, productName: "Checkout test", sizeMl: 50, quantity: 3, reason: "sold_out" }],
        // The name of a product taken off the site is private again.
        [withdrawn.variantId, { variantId: withdrawn.variantId, productName: "Perfume", sizeMl: 50, quantity: 3, reason: "not_sold" }],
      ]),
    );

    for (const [id, message] of [
      [few.variantId, "We do not have that many of this size left. Choose fewer."],
      [none.variantId, "This size is sold out."],
      [withdrawn.variantId, "This size is no longer sold."],
    ] as const) {
      await assert.rejects(setDurableCartLine(token, id, 4), { name: "DurableCartUnavailableError", message });
    }

    // Choosing fewer brings one back; removing works for the rest.
    assert.equal((await setDurableCartLine(token, few.variantId, 2)).lines.length, 2);
    await setDurableCartLine(token, none.variantId, 0);
    assert.deepEqual((await setDurableCartLine(token, withdrawn.variantId, 0)).unavailable, []);
  });

  it("does not call an item sold out while the shopper's own payment holds the last bottle", async () => {
    const last = await sellableVariant(null, 1);
    const token = await cart(1, [last.variantId]);
    await placeCheckoutOrder(
      request(1, { kind: "new", address: typedAddress() }, [last.variantId]), token, await customer(),
    );
    const read = await readDurableCart(token);
    assert.deepEqual([read.lines, read.unavailable], [[], []]);
  });

  it("answers a refused cart change with the reason and the cart as it is", async () => {
    const none = await sellableVariant(null, 0);
    const post = (id: string) => changeCart(new NextRequest("http://localhost/api/cart", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ variantId: id, quantity: 1 }),
    }));
    const refused = await post(none.variantId);
    assert.equal(refused.status, 409);
    const body = await refused.json();
    assert.equal(body.code, "CART_ITEM_UNAVAILABLE");
    assert.equal(body.error, "This size is sold out.");
    assert.deepEqual(body.cart.lines, []);
  });

  it("pages a long order history without repeating or losing an order", async () => {
    const shopper = await customer();
    const placedAt = new Date("2026-08-20T12:00:00.000Z");
    const numbers = Array.from({ length: customerOrdersPageSize + 2 }, () => `PA-PAGE-${randomUUID()}`);
    for (const orderNumber of numbers) {
      const expiresAt = new Date(Date.now() + 3_600_000);
      const [ownCart] = await db.insert(commerceCarts)
        .values({ tokenDigest: `cart-${orderNumber}`, expiresAt }).returning({ id: commerceCarts.id });
      assert.ok(ownCart);
      const [checkout] = await db.insert(checkoutSessions).values({
        cartId: ownCart.id, tokenDigest: `checkout-${orderNumber}`,
        requestId: randomUUID(), payloadDigest: orderNumber, expiresAt,
      }).returning({ id: checkoutSessions.id });
      assert.ok(checkout);
      await db.insert(commerceOrders).values({
        orderNumber,
        accessTokenDigest: `access-${orderNumber}`,
        checkoutSessionId: checkout.id,
        customerUserId: shopper.userId,
        guestEmail: shopper.email,
        subtotalAmountMinor: price,
        totalAmountMinor: price,
        shippingAddressSnapshot: { postalCode: servedPin },
        placedAt,
      });
    }
    const first = await listCustomerOrders(shopper.userId, 1);
    const second = await listCustomerOrders(shopper.userId, 2);
    assert.deepEqual([first.orders.length, second.orders.length, first.pageCount], [customerOrdersPageSize, 2, 2]);
    assert.deepEqual(
      [...first.orders, ...second.orders].map((row) => row.orderNumber).sort(),
      [...numbers].sort(),
    );
    assert.equal((await listCustomerOrders(shopper.userId, 99)).page, 2);
    assert.equal((await listCustomerOrders(shopper.userId, -4)).page, 1);
  });
});
