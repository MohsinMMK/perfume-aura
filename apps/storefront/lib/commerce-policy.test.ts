import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { commercePolicyIssues, resolveApprovedCommercePolicy } from "./commerce-policy";

const approvedSettings = {
  flatShippingAmountMinor: 9_900,
  freeShippingThresholdMinor: 200_000,
  taxTreatment: "prices_include_approved_tax",
  taxPolicyApproved: true,
  taxApprovalReference: "CA-GST-2026-08-23",
  catalogLegalApproved: true,
  legalApprovalReference: "INDIA-COUNSEL-2026-08-23",
  supportChannel: "support@perfumeaura.com",
  supportOperationsApproved: true,
  shippingPolicyApproved: true,
  returnsPolicyApproved: true,
  cancellationPolicyApproved: true,
  checkoutEnabled: true,
} as const;

describe("public commerce policy projection", () => {
  it("names each setting that still blocks checkout", () => {
    assert.deepEqual(commercePolicyIssues(null), ["Commerce settings are not saved"]);
    assert.deepEqual(commercePolicyIssues(approvedSettings), []);
    assert.deepEqual(commercePolicyIssues({ ...approvedSettings, taxTreatment: null, checkoutEnabled: false }), ["Tax treatment is not chosen", "Checkout is off"]);
  });

  it("requires both runtime release planes and every approved setting", () => {
    assert.equal(resolveApprovedCommercePolicy(approvedSettings, {
      publicRelease: false,
      checkoutReleaseApproved: true,
    }), null);
    assert.equal(resolveApprovedCommercePolicy({
      ...approvedSettings,
      returnsPolicyApproved: false,
    }, {
      publicRelease: true,
      checkoutReleaseApproved: true,
    }), null);
    assert.equal(resolveApprovedCommercePolicy({
      ...approvedSettings,
      taxApprovalReference: " ",
    }, {
      publicRelease: true,
      checkoutReleaseApproved: true,
    }), null);
    // The cart and checkout refuse any other treatment, so the page must too.
    for (const taxTreatment of [null, "", "no_tax"]) {
      assert.equal(resolveApprovedCommercePolicy({ ...approvedSettings, taxTreatment }, {
        publicRelease: true,
        checkoutReleaseApproved: true,
      }), null);
    }
    assert.equal(resolveApprovedCommercePolicy({
      ...approvedSettings,
      legalApprovalReference: null,
    }, {
      publicRelease: true,
      checkoutReleaseApproved: true,
    }), null);
  });

  it("accepts the no-GST treatment only with its approval and reference", () => {
    const release = { publicRelease: true, checkoutReleaseApproved: true };
    const noGst = { ...approvedSettings, taxTreatment: "no_tax_collected_owner_approved" };
    assert.ok(resolveApprovedCommercePolicy(noGst, release));
    assert.equal(resolveApprovedCommercePolicy({ ...noGst, taxPolicyApproved: false }, release), null);
    assert.equal(resolveApprovedCommercePolicy({ ...noGst, taxApprovalReference: null }, release), null);
  });

  it("projects only the locked approved values", () => {
    const policy = resolveApprovedCommercePolicy(approvedSettings, {
      publicRelease: true,
      checkoutReleaseApproved: true,
    });
    assert.equal(policy?.flatShippingAmountMinor, 9_900);
    assert.equal(policy?.freeShippingThresholdMinor, 200_000);
    assert.equal(policy?.supportChannel, "support@perfumeaura.com");
  });
});
