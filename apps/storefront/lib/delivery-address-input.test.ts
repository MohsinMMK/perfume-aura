import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addressLines } from "./delivery-address";
import { deliveryAddressInputSchema, savedAddressInputSchema } from "./delivery-address-input";

const typed = {
  addressType: "work",
  recipientName: " A Customer ",
  phone: "98765 43210",
  alternatePhone: "",
  addressLine1: "Flat 4, Rose Residency",
  addressLine2: "Kondapur",
  landmark: "  ",
  city: "Hyderabad",
  postalCode: "500084",
};

function issue(input: unknown): readonly [string, string] {
  const result = deliveryAddressInputSchema.safeParse(input);
  const first = result.error?.issues[0];
  assert.ok(first);
  return [first.path.join("."), first.message];
}

describe("delivery address input", () => {
  it("normalizes phones, trims text and stores empty optional fields as null", () => {
    assert.deepEqual(deliveryAddressInputSchema.parse(typed), {
      ...typed, recipientName: "A Customer", phone: "+919876543210", alternatePhone: null, landmark: null,
    });
    assert.equal(savedAddressInputSchema.parse(typed).isDefault, false);
  });

  it("reads the state the customer chose and ignores a posted owner or id", () => {
    const parsed = deliveryAddressInputSchema.parse({ ...typed, stateCode: "KA", state: "Karnataka", userId: "x", id: "y" });
    assert.equal(parsed.stateCode, "KA");
    for (const key of ["state", "userId", "id"]) assert.equal(key in parsed, false, key);
    for (const stateCode of [undefined, null, ""]) {
      assert.equal(deliveryAddressInputSchema.parse({ ...typed, stateCode }).stateCode, undefined);
    }
    assert.deepEqual(issue({ ...typed, stateCode: "XX" }), ["stateCode", "Choose the state"]);
  });

  it("names the field and the fix for each problem", () => {
    assert.deepEqual(issue({ ...typed, phone: "12345" }), ["phone", "Enter a valid Indian mobile number"]);
    assert.deepEqual(issue({ ...typed, postalCode: "050084" }), ["postalCode", "Enter a 6-digit PIN code"]);
    assert.deepEqual(issue({ ...typed, addressLine2: "" }), ["addressLine2", "Enter the area, street or locality"]);
    assert.deepEqual(issue({ ...typed, city: undefined }), ["city", "Enter the city or district"]);
    assert.deepEqual(issue({ ...typed, alternatePhone: "+91 98765 43210" }), [
      "alternatePhone", "Use a different alternate mobile number, or leave it empty",
    ]);
    assert.deepEqual(issue(null), ["", "Check the address details"]);
  });

  it("prints the address in order", () => {
    assert.deepEqual(addressLines({
      ...deliveryAddressInputSchema.parse({ ...typed, landmark: "Opposite the park" }), stateCode: "TS",
    }), ["Flat 4, Rose Residency", "Kondapur", "Landmark: Opposite the park", "Hyderabad, Telangana 500084"]);
  });
});
