import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateServiceabilityRow } from "@perfume-aura/db";
import { readShippingServiceabilityForm, shippingServiceabilityFormSchema } from "./commerce-serviceability";

function formData(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) data.set(name, value);
  return data;
}

describe("single-PIN serviceability form", () => {
  it("reads the posted fields into a row the shared validator accepts", () => {
    const parsed = shippingServiceabilityFormSchema.safeParse(readShippingServiceabilityForm(formData({
      postalCode: "500001",
      expectedUpdatedAt: "missing",
      stateCode: "TS",
      district: "Hyderabad",
      courier: "manual",
      deliveryMinBusinessDays: "1",
      deliveryMaxBusinessDays: "2",
      active: "on",
    })));
    assert.ok(parsed.success);
    assert.equal(parsed.data.active, true);
    const checked = validateServiceabilityRow({
      postalCode: parsed.data.postalCode,
      state: parsed.data.stateCode,
      district: parsed.data.district,
      courier: parsed.data.courier,
      minDays: parsed.data.deliveryMinBusinessDays,
      maxDays: parsed.data.deliveryMaxBusinessDays,
    });
    assert.deepEqual(checked, {
      ok: true,
      row: { postalCode: "500001", stateCode: "TS", district: "Hyderabad", courier: "manual", deliveryMinBusinessDays: 1, deliveryMaxBusinessDays: 2 },
    });
  });

  it("treats an unchecked Active box as inactive and refuses a malformed timestamp", () => {
    const base = { postalCode: "500001", stateCode: "TS", district: "", courier: "shiprocket", deliveryMinBusinessDays: "2", deliveryMaxBusinessDays: "4" };
    const inactive = shippingServiceabilityFormSchema.safeParse(readShippingServiceabilityForm(formData({ ...base, expectedUpdatedAt: "2026-12-20T10:00:00.000Z" })));
    assert.ok(inactive.success);
    assert.equal(inactive.data.active, false);
    assert.equal(shippingServiceabilityFormSchema.safeParse(readShippingServiceabilityForm(formData({ ...base, expectedUpdatedAt: "yesterday" }))).success, false);
  });
});
