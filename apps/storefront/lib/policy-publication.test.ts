import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { privacyDocument, returnsDocument, shippingDocument, termsDocument, type PolicyDocument } from "./policy-content";
import { resolvePolicyOperator } from "./policy-publication";

function text(document: PolicyDocument): string {
  return [document.intro, ...document.sections.flatMap((section) => [section.heading, ...section.blocks.map((block) => typeof block === "string" ? block : block.list.join(" "))])].join(" ");
}

describe("policy publication", () => {
  it("stays unpublished without the owner flag and a legal name", () => {
    assert.equal(resolvePolicyOperator({}), null);
    assert.equal(resolvePolicyOperator({ STOREFRONT_POLICIES_PUBLISHED: "true" }), null);
    assert.equal(resolvePolicyOperator({ STOREFRONT_POLICIES_PUBLISHED: "true", STOREFRONT_OPERATOR_LEGAL_NAME: "   " }), null);
    assert.equal(resolvePolicyOperator({ STOREFRONT_POLICIES_PUBLISHED: "false", STOREFRONT_OPERATOR_LEGAL_NAME: "Test Owner" }), null);
    assert.equal(resolvePolicyOperator({ STOREFRONT_POLICIES_PUBLISHED: "true", STOREFRONT_OPERATOR_LEGAL_NAME: "<script>" }), null);
  });

  it("publishes with the operator's legal name, store address and support email", () => {
    const operator = resolvePolicyOperator({ STOREFRONT_POLICIES_PUBLISHED: "true", STOREFRONT_OPERATOR_LEGAL_NAME: " Test Owner " });
    assert.ok(operator);
    assert.equal(operator.legalName, "Test Owner");
    assert.equal(operator.supportEmail, "support@perfumeaura.com");
    assert.match(operator.address, /Kondapur, Hyderabad, Telangana 500084/u);
  });
});

describe("policy content", () => {
  const operator = resolvePolicyOperator({ STOREFRONT_POLICIES_PUBLISHED: "true", STOREFRONT_OPERATOR_LEGAL_NAME: "Test Owner" });
  assert.ok(operator);
  const documents = [termsDocument(operator), shippingDocument(operator), returnsDocument(operator), privacyDocument(operator)];

  it("names the operator and the grievance officer on every page", () => {
    for (const document of documents) {
      assert.match(text(document), /Grievance Officer: Test Owner/u, document.title);
    }
  });

  it("states delivery within India by PIN code, with no Telangana limit left", () => {
    for (const document of documents) assert.doesNotMatch(text(document), /(?:within|outside|only to PIN codes in) Telangana/iu, document.title);
    for (const document of [termsDocument(operator), shippingDocument(operator)]) {
      assert.match(text(document), /We deliver within India, to the PIN codes our road couriers reach\./u);
      assert.match(text(document), /We do not deliver outside India\./u);
    }
  });

  it("uses the locked shipping, return and payment values", () => {
    const shipping = text(shippingDocument(operator));
    assert.match(shipping, /₹99/u);
    assert.match(shipping, /₹2,000/u);
    assert.match(shipping, /1 to 15 business days/u);
    assert.doesNotMatch(shipping, /3–7/u);
    assert.match(text(returnsDocument(operator)), /within 7 days of delivery/u);
    assert.match(text(termsDocument(operator)), /Cash on delivery is not offered/u);
  });

  it("promises only features that exist", () => {
    assert.doesNotMatch(text(returnsDocument(operator)), /from your order page/u);
    assert.match(text(privacyDocument(operator)), /PostHog and Cloudflare Web Analytics/u);
  });

  it("discloses that Inspired products are not the referenced brand's", () => {
    assert.match(text(termsDocument(operator)), /not that brand's product, are not made, endorsed or sponsored by it/u);
  });
});
