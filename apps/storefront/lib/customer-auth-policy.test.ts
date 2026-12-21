import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  createLazyCustomerAuthSingleton,
  customerAccountLinkingPolicy,
  customerDeletionEmailUrl,
  customerSignInHref,
  customerVerificationEmailUrl,
  normalizeCustomerCallbackURL,
  resolveCustomerGoogleProviderOptions,
  validateCustomerUserInfo,
} from "./customer-auth-policy";
import { customerGoogleEmailNotVerifiedCode } from "./customer-auth-google-errors";
import {
  resolveCustomerSettingsState,
  singleSearchParam,
} from "./customer-auth-settings";
import {
  signOutCustomerWith,
  type CustomerSilentSignInBrowser,
} from "./customer-auth-sign-out";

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

describe("unverified Google identity gate", () => {
  const google = { method: "oauth", oauth: { providerId: "google" } } as const;

  it("refuses a Google identity Google has not verified, on every action", () => {
    for (const action of ["create-user", "link-account", "sign-in"] as const) {
      for (const emailVerified of [false, undefined, "false", null, 1]) {
        assert.deepEqual(
          validateCustomerUserInfo({ user: { emailVerified }, source: { ...google, action } }),
          {
            error: customerGoogleEmailNotVerifiedCode,
            errorDescription: "Google has not verified this email address.",
          },
          `${action} ${String(emailVerified)}`,
        );
      }
    }
  });

  it("allows verified Google identities and leaves other methods alone", () => {
    assert.equal(validateCustomerUserInfo({ user: { emailVerified: true }, source: google }), undefined);
    assert.equal(validateCustomerUserInfo({ user: { emailVerified: "true" }, source: google }), undefined);
    // Email sign-up creates an unverified user by design; its own verification gate applies.
    assert.equal(
      validateCustomerUserInfo({ user: { emailVerified: false }, source: { method: "email-password" } }),
      undefined,
    );
    assert.equal(
      validateCustomerUserInfo({
        user: { emailVerified: false },
        source: { method: "oauth", oauth: { providerId: "apple" } },
      }),
      undefined,
    );
  });

  it("is wired into Better Auth's user validation", async () => {
    const configuration = await readFile(new URL("./customer-auth.ts", import.meta.url), "utf8");
    assert.match(configuration, /validateUserInfo: validateCustomerUserInfo/u);
  });
});

describe("emailed verification link", () => {
  const rewrite = (callbackURL: string) => {
    const url = new URL("https://perfumeaura.com/api/customer-auth/verify-email");
    url.searchParams.set("token", "signed.token");
    url.searchParams.set("callbackURL", callbackURL);
    const result = new URL(customerVerificationEmailUrl(url.toString()));
    assert.equal(result.origin + result.pathname, url.origin + url.pathname);
    assert.equal(result.searchParams.get("token"), "signed.token");
    return result.searchParams.get("callbackURL");
  };

  it("returns to sign-in and carries the page the customer wanted", () => {
    assert.equal(rewrite("/account"), "/account/sign-in?verification=done");
    assert.equal(rewrite("/checkout"), "/account/sign-in?verification=done&callbackURL=%2Fcheckout");
  });

  it("drops a destination on another site", () => {
    assert.equal(rewrite("https://evil.example/x"), "/account/sign-in?verification=done");
  });
});

describe("customer deletion email link", () => {
  it("opens the confirmation page instead of deleting on click", () => {
    assert.equal(
      customerDeletionEmailUrl("https://perfumeaura.com/api/customer-auth/delete-user/callback?token=abc123&callbackURL=%2F"),
      "https://perfumeaura.com/account/delete?token=abc123",
    );
  });
});

describe("customer Settings access", () => {
  const customer = { email: "customer@example.test", name: "Customer" };

  function loaders(session: { user?: { email: string; name: string } } | null, providers: string[] = []) {
    const calls: string[] = [];
    return {
      calls,
      loadSession: async () => {
        calls.push("session");
        return session;
      },
      listAccounts: async () => {
        calls.push("accounts");
        return providers.map((providerId) => ({ providerId }));
      },
    };
  }

  it("loads nothing while customer accounts are off", async () => {
    const { calls, ...load } = loaders(null);
    assert.deepEqual(
      await resolveCustomerSettingsState({ enabled: false, params: { error: "access_denied" }, ...load }),
      {
        kind: "render", email: "", name: "", hasPassword: false,
        googleConnected: false, linkError: null, linkedNotice: null,
      },
    );
    assert.deepEqual(calls, []);
  });

  it("sends a signed-out visitor to sign in and back, before reading accounts", async () => {
    const { calls, ...load } = loaders(null, ["google"]);
    assert.deepEqual(
      await resolveCustomerSettingsState({ enabled: true, params: {}, ...load }),
      { kind: "redirect", href: "/account/sign-in?callbackURL=%2Faccount%2Fsettings" },
    );
    assert.deepEqual(calls, ["session"]);
  });

  it("shows the connected notice only when Google really is connected", async () => {
    const connected = loaders({ user: customer }, ["credential", "google"]);
    assert.deepEqual(
      await resolveCustomerSettingsState({ enabled: true, params: { linked: "google" }, ...connected }),
      {
        kind: "render",
        ...customer,
        hasPassword: true,
        googleConnected: true,
        linkError: null,
        linkedNotice: "Google sign-in connected. You can now continue with Google.",
      },
    );
    const notConnected = loaders({ user: customer }, ["credential"]);
    const state = await resolveCustomerSettingsState({
      enabled: true,
      params: { linked: "google" },
      ...notConnected,
    });
    assert.equal(state.kind === "render" && state.linkedNotice, null);
  });

  it("knows a Google-only customer has no password to change", async () => {
    const state = await resolveCustomerSettingsState({
      enabled: true,
      params: {},
      ...loaders({ user: customer }, ["google"]),
    });
    assert.equal(state.kind === "render" && state.hasPassword, false);
  });

  it("maps a link error and ignores repeated query parameters", async () => {
    const signedIn = () => loaders({ user: customer }, ["credential"]);
    const single = await resolveCustomerSettingsState({
      enabled: true,
      params: { error: "access_denied" },
      ...signedIn(),
    });
    assert.match(single.kind === "render" ? single.linkError ?? "" : "", /cancelled/u);
    const repeated = await resolveCustomerSettingsState({
      enabled: true,
      params: { error: ["access_denied", "x"], linked: ["google", "google"] },
      ...signedIn(),
    });
    assert.deepEqual(repeated, {
      kind: "render",
      ...customer,
      hasPassword: true,
      googleConnected: false,
      linkError: null,
      linkedNotice: null,
    });
    assert.equal(singleSearchParam(["a", "b"]), undefined);
    assert.equal(singleSearchParam("a"), "a");
    assert.equal(singleSearchParam(undefined), undefined);
  });
});

describe("customer sign-out", () => {
  function browser(options: { preventSilentAccess?: () => Promise<void> } = {}) {
    const calls: string[] = [];
    const value: CustomerSilentSignInBrowser = {
      google: { accounts: { id: { disableAutoSelect: () => void calls.push("disableAutoSelect") } } },
      credentials: {
        preventSilentAccess:
          options.preventSilentAccess ??
          (async () => {
            calls.push("preventSilentAccess");
          }),
      },
    };
    return { calls, value };
  }

  it("blocks silent Google re-sign-in after the session ends", async () => {
    const { calls, value } = browser();
    const order: string[] = [];
    const result = await signOutCustomerWith(async () => {
      order.push("signOut");
      return { error: null };
    }, value);
    assert.deepEqual(result, { error: null });
    assert.deepEqual(order, ["signOut"]);
    assert.deepEqual(calls, ["disableAutoSelect", "preventSilentAccess"]);
  });

  it("leaves browser state alone and reports a failed sign-out", async () => {
    const { calls, value } = browser();
    const failure = { status: 500, message: "unavailable" };
    assert.deepEqual(await signOutCustomerWith(async () => ({ error: failure }), value), {
      error: failure,
    });
    assert.deepEqual(calls, []);
  });

  it("still succeeds in a browser without FedCM or Google Identity Services", async () => {
    assert.deepEqual(await signOutCustomerWith(async () => ({ error: null }), {}), { error: null });
    assert.deepEqual(await signOutCustomerWith(async () => ({ error: null }), null), { error: null });
    const { value } = browser({
      preventSilentAccess: async () => {
        throw new Error("NotSupportedError");
      },
    });
    assert.deepEqual(await signOutCustomerWith(async () => ({ error: null }), value), { error: null });
  });
});

describe("customer auth API route", () => {
  it("retries a failed Better Auth load instead of caching the failure", async () => {
    const route = await readFile(
      new URL("../app/api/customer-auth/[...all]/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /\.catch\(\(error: unknown\) => \{\s*customerAuthHandlers = undefined;\s*throw error;/u);
  });
});
