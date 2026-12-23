import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { cartDeliveryNote } from "./order-totals";

describe("authenticated UPI checkout contract", () => {
  it("derives customer identity on the server and accepts no client payment method or email", async () => {
    const [route, form, checkout] = await Promise.all([
      readFile(new URL("../app/api/checkout/route.ts", import.meta.url), "utf8"),
      readFile(new URL("../components/checkout-form.tsx", import.meta.url), "utf8"),
      readFile(new URL("./checkout.ts", import.meta.url), "utf8"),
    ]);
    assert.match(route, /getSession/);
    assert.match(route, /session\.user\.id/);
    assert.match(route, /session\.user\.email/);
    assert.doesNotMatch(form, /formData\.get\("email"\)/);
    assert.doesNotMatch(form, /paymentMethod/);
    assert.doesNotMatch(checkout, /provider:\s*"cod"/);
    assert.match(checkout, /CASHFREE_PAYMENT_TTL_MINUTES/);
    assert.match(checkout, /requestPayloadDigest/);
    assert.match(checkout, /bindCreatedCashfreePaymentAttempt/);
    assert.match(checkout, /recoverCashfreePaymentBinding/);
    assert.doesNotMatch(checkout, /transaction\.update\(paymentAttempts\)\.set\(\{[\s\S]*?providerOrderId/);
  });

  it("gates delivery on the shared Telangana serviceability rule before payment (COM-ADR-035)", async () => {
    const [checkout, pinRoute] = await Promise.all([
      readFile(new URL("./checkout.ts", import.meta.url), "utf8"),
      readFile(new URL("../app/api/delivery/pin-check/route.ts", import.meta.url), "utf8"),
    ]);
    assert.match(checkout, /findServiceablePin\(transaction, address\.postalCode\)/);
    assert.match(checkout, /address\.stateCode !== serviceability\.stateCode/);
    assert.match(checkout, /"PIN_NOT_SERVICEABLE", outsideDeliveryAreaCustomerMessage/);
    assert.ok(
      checkout.indexOf("findServiceablePin(") < checkout.indexOf("createCashfreeOrder("),
      "serviceability is checked before a payment order is created",
    );
    assert.doesNotMatch(checkout, /delhivery|indiaPost|India Post/i);
    assert.match(pinRoute, /isPinCheckAvailable\(\)/);
    assert.match(pinRoute, /isTrustedStorefrontMutation/);
    assert.match(pinRoute, /pinCheckResponse\(pin\)/);
    assert.match(pinRoute, /"Cache-Control": "no-store"/);
  });

  it("closes the page behind the release gate and the address lookups behind sign-in", async () => {
    const [page, areaRoute, customerApi] = await Promise.all([
      readFile(new URL("../app/checkout/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/api/account/delivery-area/route.ts", import.meta.url), "utf8"),
      readFile(new URL("./customer-api.ts", import.meta.url), "utf8"),
    ]);
    assert.match(page, /const policy = await loadApprovedCommercePolicy\(\);\s*if \(!policy\) notFound\(\);/);
    assert.ok(page.indexOf("notFound();") < page.indexOf("createCustomerAuth().api"));
    assert.ok(page.indexOf("!session.user.emailVerified") < page.indexOf("listCustomerAddresses("));
    assert.ok(areaRoute.indexOf("isPinCheckAvailable()") < areaRoute.indexOf("verifiedCustomer("));
    assert.match(customerApi, /isTrustedStorefrontMutation/);
    assert.match(customerApi, /emailVerified/);
  });

  it("gives an open checkout only the wordmark and the policies, and a closed one the site's own navigation", async () => {
    const [shell, routeChrome, chrome] = await Promise.all([
      readFile(new URL("../components/storefront-shell.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/storefront-route-chrome.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/checkout-chrome.tsx", import.meta.url), "utf8"),
    ]);
    assert.match(shell, /const checkoutOpen = customerAuthEnabled && isCheckoutReleaseApproved\(\);/);
    assert.match(shell, /<StorefrontHeaderChrome checkout=\{checkoutOpen \? <CheckoutHeader \/> : null\}>\s*<SiteHeader /);
    assert.match(shell, /<StorefrontRouteChrome checkout=\{checkoutOpen \? <CheckoutFooter \/> : null\}>\s*<SiteFooter /);
    // The database can close checkout too; only the shopper's cart knows that.
    assert.match(routeChrome, /usePathname\(\) === "\/checkout" && Boolean\(checkout\) && cart\?\.checkoutEnabled !== false/);
    assert.match(routeChrome, /useBareCheckout\(checkout\) \? checkout : children/);
    assert.match(routeChrome, /if \(useBareCheckout\(checkout\)\) return checkout;/);
    assert.deepEqual([...chrome.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), ["/"]);
    assert.match(chrome, /policyLinks\.map/);
  });

  it("fixes the state, takes the PIN first and holds payment until it is deliverable", async () => {
    const [fields, form] = await Promise.all([
      readFile(new URL("../components/address-fields.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/checkout-form.tsx", import.meta.url), "utf8"),
    ]);
    assert.match(fields, /value=\{indianStateNames\[stateCode\]\} readOnly/);
    assert.doesNotMatch(fields, /name="state/);
    assert.ok(fields.indexOf('name="postalCode"') < fields.indexOf('name="city"'));
    assert.match(form, /disabled=\{Boolean\(blocked\) \|\| pending \|\| loading\}/);
    assert.match(form, /if \(blocked \|\| pending \|\| loading \|\| !cart\) return;/);
  });

  it("offers payment again only on the owner's order page, never through the private link", async () => {
    const [orders, page, tokenPage, notice] = await Promise.all([
      readFile(new URL("./customer-orders.ts", import.meta.url), "utf8"),
      readFile(new URL("../app/account/orders/[orderNumber]/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/order/[token]/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/order-payment-notice.tsx", import.meta.url), "utf8"),
    ]);
    const tokenQuery = orders.slice(orders.indexOf("function getOrderStatusByAccessToken"));
    assert.ok(tokenQuery.length > 0);
    assert.doesNotMatch(tokenQuery, /providerSessionId/);
    assert.doesNotMatch(tokenPage, /OrderPaymentNotice/);
    // Payment result pages come from the database, never from the address.
    assert.match(page, /payment && order\.paymentState === "paid"/);
    assert.doesNotMatch(notice, /^import .*cashfree-js/m);
  });

  it("shows the delivery message above the subtotal in both carts, and no charge while checkout is closed", async () => {
    assert.equal(cartDeliveryNote, "Delivery: calculated at checkout from your PIN");
    for (const file of ["cart-drawer.tsx", "cart-page-content.tsx"]) {
      const source = await readFile(new URL(`../components/${file}`, import.meta.url), "utf8");
      const note = source.indexOf("<CartDelivery ");
      assert.ok(note > 0 && note < source.indexOf("Subtotal"), file);
    }
    const message = await readFile(new URL("../components/cart-delivery.tsx", import.meta.url), "utf8");
    const closed = message.indexOf("if (!cart.checkoutEnabled) return");
    assert.ok(closed > 0 && closed < message.indexOf("freeDeliveryProgress(cart"));
  });
});
