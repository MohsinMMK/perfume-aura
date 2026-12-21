import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canCancelOrder,
  canClearShipmentTracking,
  canStaffSetShipmentStatus,
  canTransitionShipment,
  isOwnRiderCourier,
  maskPhone,
  mergeShipmentTracking,
  mergeTrackingUrl,
  missingTrackingFields,
  nextShipmentSteps,
  ORDER_PAYMENT_FILTERS,
  ORDER_STAGES,
  parseOrderPaymentFilter,
  parseOrderStage,
  parseTrackingUrl,
  readShippingAddressSnapshot,
  SHIPMENT_STATUSES,
  SHIPMENT_TRANSITIONS,
  staffShipmentStatusOptions,
  STAFF_VISIBLE_ORDER_EVENT_TYPES,
  visibleOrderEvents,
} from "./commerce-fulfilment";

const saved = { courier: "Delhivery", trackingNumber: "AWB123" };

describe("shipment courier and AWB merge", () => {
  it("keeps the saved courier when the courier field is blank", () => {
    assert.deepEqual(
      mergeShipmentTracking(saved, { courier: undefined, trackingNumber: "AWB999" }),
      { courier: "Delhivery", trackingNumber: "AWB999" },
    );
  });

  it("keeps the saved AWB when the AWB field is blank", () => {
    assert.deepEqual(
      mergeShipmentTracking(saved, { courier: "Blue Dart", trackingNumber: undefined }),
      { courier: "Blue Dart", trackingNumber: "AWB123" },
    );
  });

  it("treats an empty string as blank, never as a clear", () => {
    assert.deepEqual(mergeShipmentTracking(saved, { courier: "", trackingNumber: "" }), saved);
  });

  it("starts empty when no shipment exists", () => {
    assert.deepEqual(mergeShipmentTracking(null, {}), { courier: null, trackingNumber: null });
  });
});

describe("shipment tracking requirements", () => {
  it("requires both values once shipped, delivered or returned", () => {
    for (const status of ["shipped", "out_for_delivery", "delivery_failed", "delivered", "rto"] as const) {
      assert.deepEqual(
        missingTrackingFields(status, { courier: null, trackingNumber: null }),
        ["courier", "trackingNumber"],
      );
      assert.deepEqual(missingTrackingFields(status, saved), []);
    }
  });

  it("does not require them before the parcel ships", () => {
    for (const status of ["pending", "packed", "booked", "cancelled"] as const) {
      assert.deepEqual(missingTrackingFields(status, { courier: null, trackingNumber: null }), []);
    }
  });

  it("allows a deliberate clear only before the parcel ships", () => {
    const clearable = SHIPMENT_STATUSES.filter(canClearShipmentTracking);
    assert.deepEqual(clearable, ["pending", "packed", "booked", "cancelled"]);
  });

  it("never moves a shipment backwards", () => {
    assert.equal(canTransitionShipment("shipped", "booked"), false);
    assert.equal(canTransitionShipment("delivered", "shipped"), false);
    assert.equal(canTransitionShipment("booked", "shipped"), true);
    assert.equal(canTransitionShipment("cancelled", "booked"), true);
  });
});

describe("fulfilment steps", () => {
  it("follows the normal path packed → booked → shipped → out for delivery → delivered", () => {
    const path = ["pending", "packed", "booked", "shipped", "out_for_delivery", "delivered"] as const;
    for (let index = 1; index < path.length; index += 1) {
      const from = path[index - 1];
      const to = path[index];
      assert.ok(from && to);
      assert.equal(canTransitionShipment(from, to), true, `${from} -> ${to}`);
    }
  });

  it("lets a failed attempt go out again, be delivered or return to origin", () => {
    assert.deepEqual(
      SHIPMENT_TRANSITIONS.delivery_failed,
      ["delivery_failed", "out_for_delivery", "delivered", "rto"],
    );
    assert.equal(canTransitionShipment("out_for_delivery", "delivery_failed"), true);
    assert.equal(canTransitionShipment("shipped", "delivery_failed"), true);
  });

  it("refuses illegal moves", () => {
    const illegal: Array<[(typeof SHIPMENT_STATUSES)[number], (typeof SHIPMENT_STATUSES)[number]]> = [
      ["pending", "shipped"],
      ["packed", "shipped"],
      ["booked", "out_for_delivery"],
      ["booked", "delivered"],
      ["shipped", "packed"],
      ["out_for_delivery", "shipped"],
      ["delivery_failed", "booked"],
      ["delivered", "out_for_delivery"],
      ["delivered", "delivery_failed"],
      ["rto", "delivered"],
      ["shipped", "cancelled"],
      ["delivered", "cancelled"],
      ["cancelled", "shipped"],
    ];
    for (const [from, to] of illegal) {
      assert.equal(canTransitionShipment(from, to), false, `${from} -> ${to}`);
    }
  });

  it("always allows a save in place, so details stay correctable", () => {
    for (const status of SHIPMENT_STATUSES) assert.equal(canTransitionShipment(status, status), true, status);
  });

  it("never starts a new shipment mid-delivery", () => {
    for (const status of ["pending", "packed", "booked", "cancelled"] as const) {
      assert.equal(canStaffSetShipmentStatus(null, status), true, status);
    }
    for (const status of ["shipped", "out_for_delivery", "delivery_failed", "delivered", "rto"] as const) {
      assert.equal(canStaffSetShipmentStatus(null, status), false, status);
    }
  });

  it("offers only legal moves in the status select", () => {
    assert.deepEqual(staffShipmentStatusOptions(null), ["pending", "packed", "booked", "cancelled"]);
    assert.deepEqual(
      staffShipmentStatusOptions("shipped"),
      ["shipped", "out_for_delivery", "delivery_failed", "delivered", "rto"],
    );
    assert.deepEqual(staffShipmentStatusOptions("rto"), ["rto"]);
  });

  it("offers a step button for each legal next step, never the saved status or cancel", () => {
    assert.deepEqual(nextShipmentSteps(null), ["packed", "booked"]);
    assert.deepEqual(nextShipmentSteps("packed"), ["booked"]);
    assert.deepEqual(nextShipmentSteps("booked"), ["shipped"]);
    assert.deepEqual(nextShipmentSteps("shipped"), ["out_for_delivery", "delivery_failed", "delivered", "rto"]);
    assert.deepEqual(nextShipmentSteps("delivery_failed"), ["out_for_delivery", "delivered", "rto"]);
    assert.deepEqual(nextShipmentSteps("delivered"), ["rto"]);
    assert.deepEqual(nextShipmentSteps("rto"), []);
  });

  it("names every fulfilment step in staff order history", () => {
    for (const eventType of ["packed", "shipment_booked", "shipped", "out_for_delivery", "delivery_failed", "delivered", "returned"]) {
      assert.ok(STAFF_VISIBLE_ORDER_EVENT_TYPES.has(eventType), eventType);
    }
  });
});

describe("own rider", () => {
  it("needs only the courier once shipped", () => {
    assert.equal(isOwnRiderCourier(" own RIDER "), true);
    assert.equal(isOwnRiderCourier("Delhivery"), false);
    assert.deepEqual(missingTrackingFields("shipped", { courier: "Own rider", trackingNumber: null }), []);
    assert.deepEqual(missingTrackingFields("delivered", { courier: null, trackingNumber: null }), ["courier", "trackingNumber"]);
  });
});

describe("tracking link validation", () => {
  it("accepts a public https courier page and normalizes it", () => {
    assert.deepEqual(
      parseTrackingUrl(" https://www.delhivery.com/track/package/1234567890 "),
      { ok: true, url: "https://www.delhivery.com/track/package/1234567890" },
    );
    assert.deepEqual(parseTrackingUrl("https://shiprocket.co"), { ok: true, url: "https://shiprocket.co/" });
    assert.equal(parseTrackingUrl("https://track.example.in/awb?id=AB12#top").ok, true);
  });

  it("refuses scripts, data, other schemes and unsafe hosts", () => {
    for (const value of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://www.delhivery.com/track",
      "//www.delhivery.com/track",
      "ftp://courier.example.com/x",
      "https://user:secret@courier.example.com/x",
      "https://courier.example.com@evil.example/x",
      "https://courier.example.com:8443/x",
      "https://127.0.0.1/track",
      "https://[::1]/track",
      "https://localhost/track",
      "https://intranet/track",
      "https://shop.local/track",
      "https://courier.example.com/a b",
      "https://courier.example.com/\u0000",
      "https://-bad.example.com/",
      `https://courier.example.com/${"a".repeat(2048)}`,
      "",
      "   ",
    ]) {
      assert.equal(parseTrackingUrl(value).ok, false, value);
    }
  });

  it("keeps a saved link only while it belongs to the saved AWB", () => {
    const saved = { courier: "Delhivery", trackingNumber: "AWB1", trackingUrl: "https://www.delhivery.com/t/AWB1" };
    assert.equal(mergeTrackingUrl(saved, undefined, { courier: "Delhivery", trackingNumber: "AWB1" }), saved.trackingUrl);
    assert.equal(mergeTrackingUrl(saved, undefined, { courier: "Delhivery", trackingNumber: "AWB2" }), null);
    assert.equal(
      mergeTrackingUrl(saved, "https://www.delhivery.com/t/AWB2", { courier: "Delhivery", trackingNumber: "AWB2" }),
      "https://www.delhivery.com/t/AWB2",
    );
    assert.equal(mergeTrackingUrl(saved, "https://www.delhivery.com/t/AWB1", { courier: "Own rider", trackingNumber: "AWB1" }), null);
    assert.equal(mergeTrackingUrl(null, undefined, { courier: null, trackingNumber: null }), null);
  });
});

describe("order display helpers", () => {
  it("masks all but the last four phone digits", () => {
    assert.equal(maskPhone("+91 98765 43210"), "•••••• 3210");
    assert.equal(maskPhone("12"), null);
    assert.equal(maskPhone(null), null);
  });

  it("reads partial and future address snapshots without failing", () => {
    const minimal = readShippingAddressSnapshot({ postalCode: "400001" });
    assert.equal(minimal.postalCode, "400001");
    assert.equal(minimal.recipientName, null);

    const future = readShippingAddressSnapshot({
      recipientName: "Asha",
      stateCode: "MH",
      landmark: "Near the park",
      alternatePhone: "9123456789",
      availableCouriers: ["Delhivery"],
    });
    assert.equal(future.state, "MH");
    assert.equal(future.landmark, "Near the park");
    assert.equal(future.alternatePhone, "9123456789");

    assert.equal(readShippingAddressSnapshot(null).city, null);
    assert.equal(readShippingAddressSnapshot(["x"]).city, null);
    assert.equal(readShippingAddressSnapshot({ city: 42 }).city, null);
  });
});

describe("order history visibility", () => {
  const events = [
    { eventType: "order_placed", fromStatus: null, toStatus: "pending" },
    { eventType: "payment_confirmed", fromStatus: "pending", toStatus: "confirmed" },
    { eventType: "shipment_booked", fromStatus: "confirmed", toStatus: "processing" },
    { eventType: "refund_processing", fromStatus: null, toStatus: null },
    { eventType: "refund_succeeded", fromStatus: null, toStatus: null },
  ];

  it("shows every event to payment managers", () => {
    assert.deepEqual(visibleOrderEvents(events, true), events);
  });

  it("never names payment or refund events for other viewers", () => {
    assert.deepEqual(
      visibleOrderEvents(events, false).map((event) => event.eventType),
      ["order_placed", "status_changed", "shipment_booked"],
    );
  });

  it("names only allow-listed events for other viewers", () => {
    const unknown = [
      { eventType: "cod_collected", fromStatus: "delivered", toStatus: "delivered" },
      { eventType: "invoice_issued", fromStatus: null, toStatus: null },
      { eventType: "chargeback_opened", fromStatus: "delivered", toStatus: "returned" },
      { eventType: "delivered", fromStatus: "shipped", toStatus: "delivered" },
    ];
    assert.deepEqual(
      visibleOrderEvents(unknown, false).map((event) => event.eventType),
      ["status_changed", "delivered"],
    );
  });
});

describe("order cancellation and list filters", () => {
  it("allows a cancel only while a paid order is still in the shop", () => {
    for (const status of ["confirmed", "processing"]) {
      assert.equal(canCancelOrder(status, null), true);
      assert.deepEqual(
        SHIPMENT_STATUSES.filter((shipment) => canCancelOrder(status, shipment)).toSorted(),
        ["booked", "cancelled", "packed", "pending"],
      );
    }
    for (const status of ["pending", "shipped", "delivered", "cancelled", "returned"]) {
      assert.equal(canCancelOrder(status, null), false, status);
    }
  });

  it("reads known filters and ignores anything else in the address bar", () => {
    for (const stage of ORDER_STAGES) assert.equal(parseOrderStage(stage), stage);
    for (const filter of ORDER_PAYMENT_FILTERS) assert.equal(parseOrderPaymentFilter(filter), filter);
    for (const value of [undefined, "", "all", "To_Pack", "' OR 1=1"]) {
      assert.equal(parseOrderStage(value), undefined);
      assert.equal(parseOrderPaymentFilter(value), undefined);
    }
  });
});
