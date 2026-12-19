import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  createLazyCustomerAuthSingleton,
  customerAccountLinkingPolicy,
  customerSignInHref,
  normalizeCustomerCallbackURL,
  resolveCustomerGoogleProviderOptions,
} from "./customer-auth-policy";

describe("customer callback URL policy", () => {
  it("preserves safe local paths and rejects external or protocol-relative targets", () => {
    assert.equal(normalizeCustomerCallbackURL("/checkout?from=cart"), "/checkout?from=cart");
    assert.equal(normalizeCustomerCallbackURL("https://evil.example"), "/account");
    assert.equal(normalizeCustomerCallbackURL("//evil.example/checkout"), "/account");
    assert.equal(normalizeCustomerCallbackURL("/\\evil.example"), "/account");
  });

  it("builds sign-in links that keep the requested destination", () => {
    assert.equal(customerSignInHref("/account"), "/account/sign-in");
    assert.equal(
      customerSignInHref("/account/settings"),
      "/account/sign-in?callbackURL=%2Faccount%2Fsettings",
    );
    assert.equal(customerSignInHref("https://evil.example"), "/account/sign-in");
  });
});

describe("customer Google provider policy", () => {
  it("requires a verified Google email and lets the customer choose the account", () => {
    assert.deepEqual(
      resolveCustomerGoogleProviderOptions({
        CUSTOMER_GOOGLE_CLIENT_ID: " client-id ",
        CUSTOMER_GOOGLE_CLIENT_SECRET: " client-secret ",
      }),
      {
        clientId: "client-id",
        clientSecret: "client-secret",
        prompt: "select_account",
        requireEmailVerification: true,
      },
    );
  });

  it("omits Google entirely until both credentials exist", () => {
    assert.equal(resolveCustomerGoogleProviderOptions({}), null);
    assert.equal(
      resolveCustomerGoogleProviderOptions({ CUSTOMER_GOOGLE_CLIENT_ID: "client-id" }),
      null,
    );
  });

  it("links accounts only on explicit request and never trusts Google by name", async () => {
    assert.equal(customerAccountLinkingPolicy.disableImplicitLinking, true);
    assert.equal(customerAccountLinkingPolicy.requireLocalEmailVerified, true);
    assert.equal(customerAccountLinkingPolicy.allowDifferentEmails, false);
    assert.equal("trustedProviders" in customerAccountLinkingPolicy, false);

    const configuration = await readFile(new URL("./customer-auth.ts", import.meta.url), "utf8");
    assert.doesNotMatch(configuration, /trustedProviders/u);
    assert.match(configuration, /\.\.\.customerAccountLinkingPolicy/u);
    assert.match(configuration, /resolveCustomerGoogleProviderOptions\(\)/u);
    // Owner decision: One Tap may create accounts, so oneTap() takes no disableSignUp.
    assert.match(configuration, /\[oneTap\(\)\]/u);
    assert.doesNotMatch(configuration, /oneTap\(\{/u);
  });
});

describe("customer auth instance", () => {
  it("builds Better Auth once per process and keeps the exported factory", async () => {
    let builds = 0;
    const getInstance = createLazyCustomerAuthSingleton(() => ({ build: ++builds }));
    assert.equal(getInstance(), getInstance());
    assert.equal(builds, 1);

    const configuration = await readFile(new URL("./customer-auth.ts", import.meta.url), "utf8");
    assert.match(configuration, /createLazyCustomerAuthSingleton\(buildCustomerAuth\)/u);
    assert.match(configuration, /export function createCustomerAuth\(\) \{\s*return customerAuth\(\);/u);
  });

  it("does not cache a failed build, so a configuration error can recover", () => {
    let attempts = 0;
    const getInstance = createLazyCustomerAuthSingleton(() => {
      attempts += 1;
      if (attempts === 1) throw new Error("CUSTOMER_AUTH_SECRET missing");
      return { ready: true };
    });
    assert.throws(getInstance, /CUSTOMER_AUTH_SECRET missing/u);
    assert.deepEqual(getInstance(), { ready: true });
    assert.equal(attempts, 2);
  });
});
