import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { businessDateAt } from "@perfume-aura/db";
import { completeSaleSchema, createCustomerSchema, invoiceLineSchema } from "@perfume-aura/validators";
import { containsPattern, daysLate, normalizeSearch, parseInvoiceFilter } from "./invoice-filters";
import { invoiceProgress } from "./invoice-next-step";

describe("invoice filters", () => {
  it("accepts only known tabs and keeps old links working", () => {
    assert.equal(parseInvoiceFilter("unpaid"), "unpaid");
    assert.equal(parseInvoiceFilter("issued"), "unpaid");
    assert.equal(parseInvoiceFilter("void"), "cancelled");
    for (const raw of [undefined, "", "toString", ["paid"], "ar"]) {
      assert.equal(parseInvoiceFilter(raw), "all");
    }
  });

  it("bounds the search and treats wildcards as plain text", () => {
    assert.equal(normalizeSearch("  INV-1  "), "INV-1");
    assert.equal(normalizeSearch("x".repeat(5_000)).length, 100);
    assert.equal(normalizeSearch(["a", "b"]), "");
    assert.equal(containsPattern("50%_\\"), "%50\\%\\_\\\\%");
  });
});

describe("days late", () => {
  it("counts whole calendar days, never below zero", () => {
    assert.equal(daysLate("2026-12-23", "2026-12-23"), 0);
    assert.equal(daysLate("2026-12-24", "2026-12-23"), 0);
    assert.equal(daysLate("2026-12-22", "2026-12-23"), 1);
    assert.equal(daysLate("2026-02-28", "2026-03-01"), 1);
    assert.equal(daysLate("2025-12-23", "2026-12-23"), 365);
  });

  it("turns over at midnight in the shop, not in London", () => {
    // Midnight in Karachi is 19:00 UTC.
    const before = businessDateAt(new Date("2026-12-23T18:59:59Z"), "Asia/Karachi");
    const after = businessDateAt(new Date("2026-12-23T19:00:00Z"), "Asia/Karachi");
    assert.equal(daysLate("2026-12-23", before), 0);
    assert.equal(daysLate("2026-12-23", after), 1);
  });
});

describe("the next step on an invoice", () => {
  const line = { variantId: "v1", quantity: 2, quantityFulfilled: 0 };
  const issued = { status: "issued", amountPaidCents: 0, balanceCents: 100, lines: [line] } as const;
  const owner = { takePayment: true };

  it("leads with one step for each state", () => {
    const draft = { ...issued, status: "draft" } as const;
    assert.equal(invoiceProgress({ ...draft, lines: [] }, owner).next, "add_item");
    assert.equal(invoiceProgress(draft, owner).next, "issue");
    assert.equal(invoiceProgress(issued, owner).next, "take_payment");
    assert.equal(invoiceProgress(issued, { takePayment: false }).next, "hand_over");
    const paid = { ...issued, status: "paid", amountPaidCents: 100, balanceCents: 0 } as const;
    assert.equal(invoiceProgress(paid, owner).next, "hand_over");
    assert.equal(
      invoiceProgress({ ...paid, lines: [{ ...line, quantityFulfilled: 2 }] }, owner).next,
      null,
    );
    assert.equal(invoiceProgress({ ...issued, status: "void" }, owner).next, null);
  });

  it("offers to cancel only while nothing is paid or handed over", () => {
    assert.equal(invoiceProgress(issued, owner).canCancel, true);
    assert.equal(invoiceProgress({ ...issued, amountPaidCents: 1 }, owner).canCancel, false);
    assert.equal(
      invoiceProgress({ ...issued, lines: [{ ...line, quantityFulfilled: 1 }] }, owner).canCancel,
      false,
    );
    assert.equal(invoiceProgress({ ...issued, status: "draft" }, owner).canCancel, false);
  });

  it("does not wait for items typed by hand to be handed over", () => {
    const giftWrap = { variantId: null, quantity: 1, quantityFulfilled: 0 };
    assert.equal(invoiceProgress({ ...issued, lines: [giftWrap] }, { takePayment: false }).next, null);
  });
});

describe("an item on a draft", () => {
  const item = {
    invoiceId: "2f0f3c1e-6a53-4b1c-9d3e-0a4f5b6c7d8e",
    quantity: 1,
    unitPrice: 10,
  };

  it("needs words only when it is not one of our bottles", () => {
    const variantId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    assert.equal(invoiceLineSchema.safeParse({ ...item, variantId, description: "" }).success, true);
    assert.equal(invoiceLineSchema.safeParse({ ...item, variantId: "", description: "  " }).success, false);
    assert.equal(invoiceLineSchema.safeParse({ ...item, description: "" }).success, false);
    assert.equal(invoiceLineSchema.safeParse({ ...item, description: "Gift wrap" }).success, true);
  });
});

describe("a new customer", () => {
  it("keeps the answer to a shared phone, and assumes none was given", () => {
    const customer = { name: "Asha", phone: "" };
    const sale = {
      ...customer,
      idempotencyKey: "2f0f3c1e-6a53-4b1c-9d3e-0a4f5b6c7d8e",
      lines: [{ variantId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", quantity: 1 }],
    };
    assert.equal(createCustomerSchema.parse(customer).allowSharedPhone, undefined);
    assert.equal(completeSaleSchema.parse(sale).allowSharedPhone, undefined);
    assert.equal(createCustomerSchema.parse({ ...customer, allowSharedPhone: true }).allowSharedPhone, true);
    assert.equal(completeSaleSchema.parse({ ...sale, allowSharedPhone: true }).allowSharedPhone, true);
    assert.equal(createCustomerSchema.safeParse({ ...customer, allowSharedPhone: "yes" }).success, false);
  });
});
