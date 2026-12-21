import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  courierLabel,
  deliveryAreaResponse,
  isPinCheckAvailable,
  outsideDeliveryAreaCustomerMessage,
  pinCheckResponse,
} from "./delivery-serviceability";

describe("public delivery-area check", () => {
  it("answers only deliverable and the day range, never courier, state or district", () => {
    const yes = pinCheckResponse({ stateCode: "TS", district: "Hyderabad", courier: "manual", deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 2 });
    assert.deepEqual(yes, { deliverable: true, minDays: 1, maxDays: 2 });
    assert.deepEqual(Object.keys(yes).sort(), ["deliverable", "maxDays", "minDays"]);
    assert.deepEqual(pinCheckResponse(null), { deliverable: false, minDays: null, maxDays: null });
  });

  it("adds only the district for a signed-in address form", () => {
    assert.deepEqual(
      deliveryAreaResponse({ stateCode: "TS", district: "Warangal", courier: "manual", deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 2 }),
      { deliverable: true, minDays: 1, maxDays: 2, district: "Warangal" },
    );
    assert.deepEqual(deliveryAreaResponse(null), { deliverable: false, minDays: null, maxDays: null, district: null });
  });

  it("is closed until the catalog is public, checkout is approved and a database is set", () => {
    const open = { DATABASE_URL: "set", STOREFRONT_PUBLIC_RELEASE: "true", STOREFRONT_CHECKOUT_RELEASE_APPROVED: "true" };
    assert.equal(isPinCheckAvailable(open), true);
    assert.equal(isPinCheckAvailable({ ...open, DATABASE_URL: undefined }), false);
    assert.equal(isPinCheckAvailable({ ...open, STOREFRONT_PUBLIC_RELEASE: "false" }), false);
    assert.equal(isPinCheckAvailable({ ...open, STOREFRONT_CHECKOUT_RELEASE_APPROVED: undefined }), false);
    assert.equal(isPinCheckAvailable({ ...open, STOREFRONT_PREVIEW_CATALOG: "true", STOREFRONT_PUBLIC_RELEASE: undefined }), false);
  });

  it("names the courier for the checkout snapshot and states the delivery area", () => {
    assert.equal(courierLabel("shiprocket"), "Shiprocket");
    assert.equal(courierLabel("manual"), "Own rider");
    assert.equal(outsideDeliveryAreaCustomerMessage, "We currently deliver within Telangana only.");
  });
});
