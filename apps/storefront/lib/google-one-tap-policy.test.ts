import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyCustomerGoogleAuthError,
  customerGoogleAuthFailureMessage,
  customerGoogleAuthFetchOptions,
  customerGoogleLinkRequiredHref,
} from "./customer-auth-google-errors";
import {
  customerGoogleLinkedCallbackURL,
  customerGoogleLinkErrorCallbackURL,
  customerGoogleLinkErrorMessage,
} from "./customer-auth-link-policy";
import {
  customerSignInHrefFromPath,
  googleOneTapCallbackURL,
  shouldOfferGoogleOneTap,
} from "./google-one-tap-policy";

describe("Google One Tap route policy", () => {
  it("offers sign-in only on discovery and shopping routes", () => {
    for (const pathname of [
      "/",
      "/shop",
      "/products/aura-elixir",
      "/collections/signature",
      "/cart",
      "/search",
      "/find-your-scent",
    ]) {
      assert.equal(shouldOfferGoogleOneTap(pathname), true, pathname);
    }
  });

  it("does not interrupt account, checkout, order, or policy flows", () => {
    for (const pathname of [
      "/account/sign-in",
      "/account/settings",
      "/checkout",
      "/order/private-token",
      "/privacy",
      "/terms",
    ]) {
      assert.equal(shouldOfferGoogleOneTap(pathname), false, pathname);
    }
  });

  it("preserves the current local path and query for sign-in", () => {
    assert.equal(
      googleOneTapCallbackURL("/shop", "?collection=signature&page=2"),
      "/shop?collection=signature&page=2",
    );
    assert.equal(
      googleOneTapCallbackURL("/products/aura-elixir", "variant=100ml"),
      "/products/aura-elixir?variant=100ml",
    );
  });

  it("rejects external and protocol-relative callbacks", () => {
    assert.equal(googleOneTapCallbackURL("//example.com", ""), "/account");
    assert.equal(googleOneTapCallbackURL("https://example.com", ""), "/account");
    assert.equal(googleOneTapCallbackURL("/shop\\example", ""), "/account");
  });
});

describe("Google sign-in failure handling", () => {
  it("recognises an email/password customer who has not connected Google", () => {
    // Better Auth's One Tap callback: 401 with only a message.
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 401, message: "account not linked" }),
      "account-not-linked",
    );
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 401, code: "ACCOUNT_NOT_LINKED" }),
      "account-not-linked",
    );
  });

  it("sends that customer to password sign-in, then Settings to connect Google", () => {
    const target = new URL(customerGoogleLinkRequiredHref, "https://perfumeaura.com");
    assert.equal(target.pathname, "/account/sign-in");
    assert.equal(target.searchParams.get("google"), "link-required");
    assert.equal(target.searchParams.get("callbackURL"), "/account/settings");
  });

  it("explains unverified Google emails, rate limits and other failures", () => {
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 403, code: "EMAIL_NOT_VERIFIED" }),
      "email-not-verified",
    );
    assert.equal(classifyCustomerGoogleAuthError({ status: 429 }), "rate-limited");
    assert.equal(classifyCustomerGoogleAuthError({ status: 400, message: "invalid id token" }), "unavailable");
    assert.equal(classifyCustomerGoogleAuthError(null), "unavailable");
    assert.match(customerGoogleAuthFailureMessage("email-not-verified"), /verification link/u);
    assert.match(customerGoogleAuthFailureMessage("unavailable"), /email and password/u);
  });
});

describe("Google sign-in fetch options", () => {
  function capture(active = true) {
    const calls: string[] = [];
    const options = customerGoogleAuthFetchOptions({
      isActive: () => active,
      onRequest: () => calls.push("request"),
      onLinkRequired: (href) => calls.push(`link:${href}`),
      onFailure: (message) => calls.push(`failure:${message}`),
    });
    return { calls, options };
  }

  it("routes an unlinked password account to sign-in and shows other failures", () => {
    const { calls, options } = capture();
    options.onRequest();
    options.onError({ error: { status: 401, message: "account not linked" } });
    options.onError({ error: { status: 403, code: "EMAIL_NOT_VERIFIED" } });
    assert.deepEqual(calls, [
      "request",
      `link:${customerGoogleLinkRequiredHref}`,
      `failure:${customerGoogleAuthFailureMessage("email-not-verified")}`,
    ]);
  });

  it("ignores results after the prompt or button has unmounted", () => {
    const { calls, options } = capture(false);
    options.onRequest();
    options.onError({ error: { status: 401, message: "account not linked" } });
    assert.deepEqual(calls, []);
  });
});

describe("Google account linking", () => {
  it("returns to Settings on success and on error", () => {
    assert.equal(customerGoogleLinkedCallbackURL, "/account/settings?linked=google");
    assert.equal(customerGoogleLinkErrorCallbackURL, "/account/settings");
  });

  it("maps Better Auth link error codes to fixed copy and never echoes the code", () => {
    assert.equal(customerGoogleLinkErrorMessage(undefined), null);
    assert.match(customerGoogleLinkErrorMessage("email_does_not_match") ?? "", /same email/u);
    assert.match(
      customerGoogleLinkErrorMessage("account_already_linked_to_different_user") ?? "",
      /another Perfume Aura account/u,
    );
    assert.match(customerGoogleLinkErrorMessage("unable_to_link_account") ?? "", /verified/u);
    for (const code of ["<script>alert(1)</script>", "constructor", "__proto__"]) {
      assert.equal(
        customerGoogleLinkErrorMessage(code),
        "Google could not be connected. Please try again.",
      );
    }
  });
});

describe("header sign-in link", () => {
  it("returns the customer to the page they were on", () => {
    assert.equal(customerSignInHrefFromPath("/"), "/account/sign-in");
    assert.equal(customerSignInHrefFromPath("/account/sign-in"), "/account/sign-in");
    assert.equal(
      customerSignInHrefFromPath("/products/aura-elixir"),
      "/account/sign-in?callbackURL=%2Fproducts%2Faura-elixir",
    );
    assert.equal(customerSignInHrefFromPath("//evil.example"), "/account/sign-in");
  });
});
