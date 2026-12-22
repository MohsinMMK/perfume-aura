import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customerCanAskToCancel,
  customerOrderStatusLabel,
  customerOrderTimeline,
  customerPaymentLabel,
  customerPaymentStep,
  customerShipmentStatusLabels,
  customerShipmentView,
  orderAddressLines,
  safeCustomerTrackingUrl,
} from "./customer-order-tracking";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 10, minute));

describe("customer shipment labels", () => {
  it("uses the plan's wording for every status", () => {
    assert.deepEqual(customerShipmentStatusLabels, {
      pending: "Order placed",
      packed: "Packed",
      booked: "Packed",
      shipped: "Shipped",
      out_for_delivery: "Out for delivery",
      delivery_failed: "Delivery attempt failed",
      delivered: "Delivered",
      rto: "Returning to us",
      cancelled: "Cancelled",
    });
  });

  it("never shows a raw order status code", () => {
    assert.equal(customerOrderStatusLabel("processing"), "Preparing your order");
    assert.equal(customerOrderStatusLabel("some_future_status"), "In progress");
  });
});

describe("customer payment state", () => {
  const now = at(30);
  const open = { status: "pending", providerSessionId: "session", providerOrderExpiresAt: at(31) };
  const pending = { orderStatus: "pending", paymentState: "prepaid_pending" };

  it("calls an unpaid checkout an unfinished payment, not a cancellation", () => {
    assert.equal(customerOrderStatusLabel("cancelled", "failed"), "Payment not completed");
    assert.equal(customerOrderStatusLabel("cancelled", "refunded"), "Cancelled");
    assert.equal(customerPaymentLabel("prepaid_pending"), "Awaiting payment");
    assert.equal(customerPaymentLabel("some_future_state"), "Being checked");
    assert.deepEqual(customerPaymentStep({
      orderStatus: "cancelled", paymentState: "failed", attempt: { ...open, status: "failed" },
    }, now), { kind: "not_completed" });
  });

  it("lets the customer pay only while the Cashfree order is open", () => {
    assert.deepEqual(customerPaymentStep({ ...pending, attempt: open }, now), {
      kind: "payable", providerSessionId: "session", expiresAt: at(31),
    });
    for (const attempt of [
      { ...open, providerOrderExpiresAt: now },
      { ...open, providerOrderExpiresAt: null },
      { ...open, providerSessionId: null },
      { ...open, status: "failed" },
      undefined,
    ]) {
      assert.deepEqual(customerPaymentStep({ ...pending, attempt }, now), { kind: "confirming" });
    }
  });

  it("tells a customer whose order closed with their money here that it will be refunded", () => {
    const attempt = { ...open, status: "succeeded" };
    for (const paymentState of ["paid", "partially_refunded"]) {
      assert.deepEqual(
        customerPaymentStep({ orderStatus: "cancelled", paymentState, attempt }, now),
        { kind: "refund_due" },
      );
    }
    assert.deepEqual(
      customerPaymentStep({ orderStatus: "cancelled", paymentState: "refunded", attempt }, now),
      { kind: "settled" },
    );
  });

  it("offers nothing to pay once the order has moved on", () => {
    for (const orderStatus of ["confirmed", "processing", "delivered"]) {
      assert.deepEqual(
        customerPaymentStep({ orderStatus, paymentState: "paid", attempt: open }, now),
        { kind: "settled" },
      );
    }
  });

  it("offers cancellation only before the parcel leaves", () => {
    assert.equal(customerCanAskToCancel("confirmed", undefined), true);
    assert.equal(customerCanAskToCancel("processing", "booked"), true);
    assert.equal(customerCanAskToCancel("processing", "shipped"), false);
    assert.equal(customerCanAskToCancel("pending", undefined), false);
    assert.equal(customerCanAskToCancel("delivered", "delivered"), false);
  });
});

describe("customer order timeline", () => {
  it("shows only allow-listed events, as labels and times, oldest first", () => {
    const timeline = customerOrderTimeline([
      { eventType: "shipped", createdAt: at(5) },
      { eventType: "order_placed", createdAt: at(0) },
      { eventType: "payment_confirmed", createdAt: at(1) },
      { eventType: "packed", createdAt: at(2) },
      { eventType: "shipment_booked", createdAt: at(3) },
      { eventType: "internal_note_added", createdAt: at(4) },
      { eventType: "chargeback_opened", createdAt: at(4) },
      { eventType: "out_for_delivery", createdAt: at(6) },
      { eventType: "delivery_failed", createdAt: at(7) },
      { eventType: "out_for_delivery", createdAt: at(8) },
      { eventType: "delivered", createdAt: at(9) },
    ]);
    assert.deepEqual(timeline, [
      { label: "Order placed", at: at(0) },
      { label: "Payment confirmed", at: at(1) },
      { label: "Packed", at: at(2) },
      { label: "Shipped", at: at(5) },
      { label: "Out for delivery", at: at(6) },
      { label: "Delivery attempt failed", at: at(7) },
      { label: "Out for delivery", at: at(8) },
      { label: "Delivered", at: at(9) },
    ]);
  });

  it("drops every field but the label and time, even when the row carries more", () => {
    const row = {
      eventType: "returned",
      createdAt: at(1),
      actorId: "ops-user-123",
      metadata: { note: "internal" },
      idempotencyKey: "shipment:secret",
    };
    const [entry] = customerOrderTimeline([row]);
    assert.deepEqual(Object.keys(entry ?? {}).sort(), ["at", "label"]);
    assert.equal(entry?.label, "Returning to us");
  });
});

describe("customer tracking link", () => {
  it("keeps a public https courier page", () => {
    assert.equal(
      safeCustomerTrackingUrl("https://www.delhivery.com/track/package/123"),
      "https://www.delhivery.com/track/package/123",
    );
  });

  it("renders no link for anything unsafe", () => {
    for (const value of [
      null,
      undefined,
      "",
      "javascript:alert(1)",
      "data:text/html,hi",
      "http://www.delhivery.com/t",
      "https://user:pass@courier.example.com/t",
      "https://courier.example.com:444/t",
      "https://127.0.0.1/t",
      "https://localhost/t",
      "https://printer.local/t",
      "https://courier.example.com/a b",
    ]) {
      assert.equal(safeCustomerTrackingUrl(value), null, String(value));
    }
  });
});

describe("customer shipment view", () => {
  it("returns only status label, courier, AWB and a safe link", () => {
    const row = {
      status: "out_for_delivery" as const,
      courier: "Delhivery",
      trackingNumber: "AWB123",
      trackingUrl: "https://www.delhivery.com/t/AWB123",
      deliveryFailureReason: "Customer not reachable",
      actorId: "ops-user-123",
      codAmountMinor: 0,
      rawPayload: { courierCode: "OFD" },
    };
    const view = customerShipmentView(row);
    assert.deepEqual(view, {
      status: "out_for_delivery",
      statusLabel: "Out for delivery",
      courier: "Delhivery",
      trackingNumber: "AWB123",
      trackingUrl: "https://www.delhivery.com/t/AWB123",
    });
    assert.deepEqual(Object.keys(view ?? {}).sort(), ["courier", "status", "statusLabel", "trackingNumber", "trackingUrl"]);
  });

  it("shows our own rider by a customer name and never links it", () => {
    assert.deepEqual(
      customerShipmentView({ status: "shipped", courier: "Own rider", trackingNumber: null, trackingUrl: "https://example.com/x" }),
      {
        status: "shipped",
        statusLabel: "Shipped",
        courier: "Perfume Aura delivery rider",
        trackingNumber: null,
        trackingUrl: null,
      },
    );
  });

  it("drops an unsafe stored link", () => {
    assert.equal(
      customerShipmentView({ status: "shipped", courier: "Delhivery", trackingNumber: "A1", trackingUrl: "javascript:alert(1)" })?.trackingUrl,
      null,
    );
    assert.equal(customerShipmentView(null), null);
  });
});

describe("order delivery address", () => {
  it("shows the landmark and alternate phone an order was placed with", () => {
    assert.deepEqual(orderAddressLines({
      recipientName: "A Customer",
      phone: "+919876543210",
      alternatePhone: "+919876543211",
      addressLine1: "Flat 4, Rose Residency",
      addressLine2: "Kondapur",
      landmark: "Opposite the park",
      city: "Hyderabad",
      state: "Telangana",
      stateCode: "TS",
      postalCode: "500084",
      availableCouriers: ["Own rider"],
    }), [
      "A Customer",
      "Flat 4, Rose Residency",
      "Kondapur",
      "Landmark: Opposite the park",
      "Hyderabad, Telangana, 500084",
      "+919876543210, +919876543211",
    ]);
  });

  it("still reads an order placed before the address book", () => {
    assert.deepEqual(orderAddressLines({
      recipientName: "A Customer", phone: "+919876543210", addressLine1: "10 Test Road",
      addressLine2: null, city: "Hyderabad", state: "Telangana", postalCode: "500001",
    }), ["A Customer", "10 Test Road", "Hyderabad, Telangana, 500001", "+919876543210"]);
    assert.deepEqual(orderAddressLines(null), []);
  });
});
