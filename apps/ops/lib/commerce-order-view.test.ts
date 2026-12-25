/** What the order screens say: search text, the next step, the five steps, history, emails and the opening list. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openingSteps } from "./commerce-checkout-gates";
import { nextOrderStep, orderItemsText, orderPaymentWord, orderStatusWord, type OrderProgress } from "./commerce-fulfilment";
import { buildOrderHistory, visibleEmailKinds } from "./commerce-order-history";
import { orderSteps } from "./commerce-order-steps";
import { cleanSearch, likePattern, SEARCH_MAX_LENGTH } from "./commerce-search";

const order = (values: Partial<OrderProgress> = {}): OrderProgress => ({
  status: "confirmed", shipmentStatus: null, canSend: true, awaitsParcel: false, ...values,
});
const next = (values: Partial<OrderProgress>, isRefundDue: boolean | null = false) => nextOrderStep({ ...order(values), isRefundDue });

describe("order search text", () => {
  it("is bounded and reads %, _ and \\ as typed", () => {
    assert.equal(cleanSearch("  Asha \n Rao "), "Asha Rao");
    assert.equal(cleanSearch("x".repeat(500)).length, SEARCH_MAX_LENGTH);
    assert.equal(likePattern("50%_\\"), "%50\\%\\_\\\\%");
    assert.equal(likePattern("   "), null);
    assert.equal(likePattern(undefined), null);
  });
});

describe("next step of an order", () => {
  it("follows the parcel from packing to the door", () => {
    assert.deepEqual(next({}), { kind: "shipment", step: "packed" });
    assert.equal(next({ status: "processing", shipmentStatus: "packed" })?.kind, "order");
    assert.deepEqual(next({ status: "processing", shipmentStatus: "booked" }), { kind: "shipment", step: "shipped" });
    assert.deepEqual(next({ status: "shipped", shipmentStatus: "shipped" }), { kind: "shipment", step: "out_for_delivery" });
    assert.deepEqual(next({ status: "shipped", shipmentStatus: "out_for_delivery" }), { kind: "shipment", step: "delivered" });
    assert.equal(next({ status: "delivered", shipmentStatus: "delivered" }), null);
  });

  it("never sends an order that is unpaid, cancelled or being refunded in full", () => {
    assert.equal(next({ status: "pending", canSend: false }), null);
    assert.equal(next({ status: "cancelled", canSend: false }), null);
    assert.equal(next({ canSend: false }, null), null);
    assert.deepEqual(next({ canSend: false }), { kind: "order", task: "cancel", label: "Cancel order" });
    assert.deepEqual(next({ canSend: false }, true), { kind: "order", task: "refund", label: "Send refund" });
    assert.equal(orderStatusWord(order({ canSend: false })).label, "Do not send");
  });

  it("asks for the refund only when no parcel is waiting", () => {
    assert.deepEqual(next({ status: "cancelled", canSend: false }, true), { kind: "order", task: "refund", label: "Send refund" });
    assert.deepEqual(next({}, true), { kind: "shipment", step: "packed" });
    assert.equal(next({ status: "cancelled", canSend: false }, null), null, "staff are not told that money is owed");
  });

  it("names one payment state", () => {
    const word = (isRefundDue: boolean, isRefundOnItsWay: boolean) => orderPaymentWord({ paymentState: "paid", isRefundDue, isRefundOnItsWay }).label;
    assert.deepEqual([word(false, false), word(true, true), word(false, true)], ["Paid", "Refund to send", "Refund on its way"]);
  });
});

describe("steps of an order", () => {
  const active = (values: Partial<OrderProgress>) => orderSteps({ ...order(values), paymentState: null })?.active;

  it("marks the step being worked on", () => {
    assert.equal(active({ status: "pending", canSend: false }), 0);
    assert.equal(active({}), 1);
    assert.equal(active({ status: "processing", shipmentStatus: "packed" }), 2);
    assert.equal(active({ status: "shipped", shipmentStatus: "shipped" }), 3);
    assert.equal(active({ status: "shipped", shipmentStatus: "out_for_delivery" }), 4);
    assert.equal(active({ status: "delivered", shipmentStatus: "delivered" }), 5);
    assert.equal(active({ status: "cancelled", canSend: false }), undefined);
    assert.equal(active({ canSend: false }), undefined);
  });

  it("shows a failed delivery and a parcel coming back", () => {
    const failed = orderSteps({ ...order({ status: "shipped", shipmentStatus: "delivery_failed" }), paymentState: null });
    assert.equal(failed?.steps[3]?.status, "error");
    const back = orderSteps({ ...order({ status: "returned", shipmentStatus: "rto", awaitsParcel: true }), paymentState: null });
    assert.match(back?.steps[4]?.label ?? "", /coming back/i);
  });

  it("tells staff nothing about a refund", () => {
    const staff = orderSteps({ ...order(), paymentState: null });
    assert.doesNotMatch(JSON.stringify(staff), /refund/i);
    const manager = orderSteps({ ...order(), paymentState: "partially_refunded" });
    assert.match(JSON.stringify(manager), /refund/i);
  });
});

describe("order history", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 10, minute));
  const event = (id: string, eventType: string, minute: number, moneyId: string | null = null) => ({
    id, eventType, fromStatus: null, toStatus: null, moneyId, actorName: null, createdAt: at(minute),
  });

  it("merges everything newest first and tells each thing once", () => {
    const lines = buildOrderHistory({
      events: [event("1", "order_placed", 0), event("2", "payment_confirmed", 1, "pay"), event("3", "packed", 2)],
      parcelEvents: [{
        id: "4", source: "manual", fromStatus: null, toStatus: "packed", courier: null, trackingNumber: null,
        carrierStatusText: null, actorName: "Asha", occurredAt: at(2),
      }],
      payments: [{ id: "pay", status: "succeeded", amountMinor: 77_900, verifiedAt: at(1), updatedAt: at(1) }],
      refunds: [{ id: "back", amountMinor: 10_000, reason: "One bottle broke", createdAt: at(5) }],
    });
    assert.deepEqual(lines.map((line) => line.text), ["Refund asked for", "Parcel packed", "Payment received", "Order placed"]);
    assert.match(lines[0]?.detail ?? "", /100.*One bottle broke/);
    assert.equal(lines[1]?.by, "Asha");
    assert.match(lines[2]?.detail ?? "", /779/);
  });

  it("keeps payment and refund emails from staff", () => {
    assert.ok(visibleEmailKinds(true).includes("refund_succeeded"));
    assert.ok(visibleEmailKinds(false).includes("order_shipped"));
    assert.ok(visibleEmailKinds(false).every((kind) => !/refund|payment/.test(kind)));
  });

  it("shortens the items to one line", () => {
    const item = { productName: "Oud", sizeMl: 50, quantity: 2 };
    assert.deepEqual(orderItemsText([item, item]), { first: "2 × Oud 50 ml", more: "+1 more" });
    assert.deepEqual(orderItemsText([]), { first: "No items", more: null });
  });
});

describe("before you open", () => {
  const settings = {
    flatShippingAmountMinor: 9_900, freeShippingThresholdMinor: 200_000, taxPolicyApproved: true, taxApprovalReference: "CA note",
    catalogLegalApproved: true, legalApprovalReference: "Owner note", supportChannel: "support@perfumeaura.com",
    supportOperationsApproved: true, shippingPolicyApproved: true, returnsPolicyApproved: true, cancellationPolicyApproved: true,
  };
  const ready = { perfumes: 1, pinCodes: 1 };
  const left = (values: Partial<typeof settings>, readiness = ready) =>
    openingSteps({ ...settings, ...values }, readiness).filter((step) => !step.isDone).map((step) => step.label);

  it("is finished only when every rule for checkout is met", () => {
    assert.deepEqual(left({}), []);
    assert.equal(openingSteps(null, { perfumes: 0, pinCodes: 0 }).filter((step) => step.isDone).length, 0);
    assert.equal(left({}, { perfumes: 0, pinCodes: 1 }).length, 1);
    assert.equal(left({}, { perfumes: 1, pinCodes: 0 }).length, 1);
    for (const broken of [
      { flatShippingAmountMinor: 5_000 }, { freeShippingThresholdMinor: 99_900 }, { taxPolicyApproved: false },
      { taxApprovalReference: "  " }, { catalogLegalApproved: false }, { legalApprovalReference: "" },
      { supportChannel: "someone@example.invalid" }, { supportOperationsApproved: false },
      { shippingPolicyApproved: false }, { returnsPolicyApproved: false }, { cancellationPolicyApproved: false },
    ]) assert.equal(left(broken).length, 1, JSON.stringify(broken));
  });
});
