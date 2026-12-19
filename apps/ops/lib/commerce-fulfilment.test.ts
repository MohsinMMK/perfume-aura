import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canClearShipmentTracking,
  canTransitionShipment,
  maskPhone,
  mergeShipmentTracking,
  missingTrackingFields,
  readShippingAddressSnapshot,
  SHIPMENT_STATUSES,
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
    for (const status of ["shipped", "delivered", "rto"] as const) {
      assert.deepEqual(
        missingTrackingFields(status, { courier: null, trackingNumber: null }),
        ["courier", "trackingNumber"],
      );
      assert.deepEqual(missingTrackingFields(status, saved), []);
    }
  });

  it("does not require them before the parcel ships", () => {
    for (const status of ["pending", "booked", "cancelled"] as const) {
      assert.deepEqual(missingTrackingFields(status, { courier: null, trackingNumber: null }), []);
    }
  });

  it("allows a deliberate clear only before the parcel ships", () => {
    const clearable = SHIPMENT_STATUSES.filter(canClearShipmentTracking);
    assert.deepEqual(clearable, ["pending", "booked", "cancelled"]);
  });

  it("never moves a shipment backwards", () => {
    assert.equal(canTransitionShipment("shipped", "booked"), false);
    assert.equal(canTransitionShipment("delivered", "shipped"), false);
    assert.equal(canTransitionShipment("booked", "shipped"), true);
    assert.equal(canTransitionShipment("cancelled", "booked"), true);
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
