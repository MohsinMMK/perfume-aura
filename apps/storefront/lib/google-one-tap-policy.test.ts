import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  classifyCustomerGoogleAuthError,
  customerGoogleAuthFailureMessage,
  customerGoogleAuthFetchOptions,
  customerGoogleEmailNotVerifiedCode,
  customerGoogleLinkRequiredHref,
} from "./customer-auth-google-errors";
import {
  customerGoogleLinkedCallbackURL,
  customerGoogleLinkErrorCallbackURL,
  customerGoogleLinkErrorMessage,
} from "./customer-auth-link-policy";
import { browserDrawsGoogleCard } from "./google-identity";
import {
  customerSignInHrefFromPath,
  googleOneTapCallbackURL,
  shouldOfferGoogleOneTap,
} from "./google-one-tap-policy";

describe("Google One Tap route policy", () => {
  it("offers sign-in on every public page", () => {
    for (const pathname of [
      "/",
      "/shop",
      "/products/aura-elixir",
      "/collections/signature",
      "/cart",
      "/search",
      "/find-your-scent",
      "/about",
      "/contact",
      "/privacy",
      "/terms",
    ]) {
      assert.equal(shouldOfferGoogleOneTap(pathname), true, pathname);
    }
  });

  it("stays away from account, checkout and private order pages", () => {
    for (const pathname of [
      "/account",
      "/account/sign-in",
      "/account/settings",
      "/checkout",
      "/order/private-token",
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

describe("Google card", () => {
  const chrome = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const draws = (over: Partial<Parameters<typeof browserDrawsGoogleCard>[0]>) =>
    browserDrawsGoogleCard({ hasIdentityCredential: true, isBrave: false, userAgent: chrome, ...over });

  it("puts nothing of ours behind the card Chrome draws itself", () => {
    assert.equal(draws({}), true);
  });

  it("checks for Google's own card in every other browser", () => {
    assert.equal(draws({ hasIdentityCredential: false }), false, "Dia, Safari and Firefox");
    assert.equal(draws({ isBrave: true }), false, "Brave");
    for (const brand of ["Edg/143.0.0.0", "OPR/120.0.0.0", "SamsungBrowser/29.0"]) {
      assert.equal(draws({ userAgent: `${chrome} ${brand}` }), false, brand);
    }
  });

  it("starts Google once, never signs anyone in without a click, and gives prompt() no listener", async () => {
    const source = await readFile(new URL("./google-identity.ts", import.meta.url), "utf8");
    assert.equal(source.match(/\.initialize\(\{/gu)?.length, 1);
    assert.match(source, /auto_select: false/u);
    // Google warns about any listener: the display moments are being retired.
    assert.equal(source.match(/google\.prompt\(([^)]*)\)/u)?.[1], "");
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

  it("sends that customer to password sign-in and keeps the page they asked for", () => {
    const target = new URL(
      customerGoogleLinkRequiredHref("/products/oud-noir?size=50ml"),
      "https://perfumeaura.com",
    );
    assert.equal(target.pathname, "/account/sign-in");
    assert.equal(target.searchParams.get("google"), "link-required");
    assert.equal(target.searchParams.get("callbackURL"), "/products/oud-noir?size=50ml");
    for (const unsafe of ["https://evil.example/x", "//evil.example", "/\\evil", "/account"]) {
      const fallback = new URL(customerGoogleLinkRequiredHref(unsafe), "https://perfumeaura.com");
      assert.equal(fallback.searchParams.get("google"), "link-required");
      assert.equal(fallback.searchParams.get("callbackURL"), null, unsafe);
    }
  });

  it("explains unverified Google emails, rate limits and other failures", () => {
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 403, code: "EMAIL_NOT_VERIFIED" }),
      "email-not-verified",
    );
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 403, code: customerGoogleEmailNotVerifiedCode }),
      "email-not-verified",
    );
    // Only the code decides: a CSRF or origin refusal is also a 403.
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 403, message: "Invalid origin" }),
      "unavailable",
    );
    assert.equal(
      classifyCustomerGoogleAuthError({ status: 403, code: "INVALID_ORIGIN" }),
      "unavailable",
    );
    assert.equal(classifyCustomerGoogleAuthError({ status: 429 }), "rate-limited");
    assert.equal(classifyCustomerGoogleAuthError({ status: 400, message: "invalid id token" }), "unavailable");
    assert.equal(classifyCustomerGoogleAuthError(null), "unavailable");
    assert.match(customerGoogleAuthFailureMessage("email-not-verified"), /Google has not verified/u);
    assert.doesNotMatch(customerGoogleAuthFailureMessage("email-not-verified"), /inbox/u);
    assert.match(customerGoogleAuthFailureMessage("unavailable"), /continue with your email/u);
  });
});

describe("Google sign-in fetch options", () => {
  function capture(active = true) {
    const calls: string[] = [];
    const options = customerGoogleAuthFetchOptions({
      isActive: () => active,
      callbackURL: "/shop?family=woody",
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
      `link:/account/sign-in?google=link-required&callbackURL=%2Fshop%3Ffamily%3Dwoody`,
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
    assert.match(
      customerGoogleLinkErrorMessage(customerGoogleEmailNotVerifiedCode) ?? "",
      /Google has not verified/u,
    );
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
