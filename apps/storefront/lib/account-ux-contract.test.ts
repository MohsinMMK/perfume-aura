import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

describe("customer account experience", () => {
  it("keeps sign-in familiar and removes internal release language", async () => {
    const [accountForm, passwordField] = await Promise.all([
      readFile(new URL("../components/account-form.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/password-field.tsx", import.meta.url), "utf8"),
    ]);

    assert.match(accountForm, /Continue with Google/u);
    assert.match(accountForm, /Forgot password\?/u);
    assert.match(accountForm, /mode === "sign-in" && enabled \? \(\s*<Link\s+href="\/account\/recover"/u);
    assert.match(passwordField, /visible \? "Hide" : "Show"\} \$\{label\.toLowerCase\(\)\}/u);
    assert.match(passwordField, /Use 12–256 characters/u);
    assert.match(accountForm, /Resend verification email/u);
    assert.match(accountForm, /If this email has an account/u);
    assert.doesNotMatch(accountForm, /production secret|callback domains|provider credentials/u);
    assert.doesNotMatch(accountForm, /^import .*customer-auth-client/mu);
  });

  it("preserves the requested destination between sign-in and registration", async () => {
    const [signInPage, registerPage] = await Promise.all([
      readFile(
        new URL("../app/account/sign-in/page.tsx", import.meta.url),
        "utf8",
      ),
      readFile(
        new URL("../app/account/register/page.tsx", import.meta.url),
        "utf8",
      ),
    ]);

    assert.match(signInPage, /normalizeCustomerCallbackURL/u);
    assert.match(signInPage, /Sign in to continue checkout\. Your cart is saved\./u);
    assert.match(signInPage, /account\/register\?callbackURL=/u);
    assert.match(signInPage, /footer=\{enabled \? /u);
    assert.match(registerPage, /normalizeCustomerCallbackURL/u);
    assert.match(registerPage, /account\/sign-in\?callbackURL=/u);
  });

  it("uses a focused auth route without the storefront footer or WhatsApp action", async () => {
    const [routeChrome, shell] = await Promise.all([
      readFile(
        new URL("../components/storefront-route-chrome.tsx", import.meta.url),
        "utf8",
      ),
      readFile(
        new URL("../components/storefront-shell.tsx", import.meta.url),
        "utf8",
      ),
    ]);

    assert.match(routeChrome, /\/account\/sign-in/u);
    assert.match(routeChrome, /\/account\/register/u);
    assert.match(routeChrome, /\/account\/recover/u);
    assert.match(routeChrome, /focusedAccountRoutes\.has\(pathname\) \? null : children/u);
    assert.match(shell, /<StorefrontRouteChrome checkout=/u);
    assert.match(shell, /<SiteFooter \/>/u);
    assert.match(shell, /<WhatsAppContactAction \/>/u);
  });

  it("tells customers that signing in with Google or a code creates an account", async () => {
    const [accountForm, oneTapPrompt] = await Promise.all([
      readFile(new URL("../components/account-form.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/google-one-tap-fallback.tsx", import.meta.url), "utf8"),
    ]);

    // Only where signing in can create one, never the flags-off preview.
    assert.match(accountForm, /mode === "sign-in" && enabled && \(byCode \|\| showGoogle\) \? \(/u);
    assert.match(accountForm, /Your account is created when you/u);
    for (const source of [accountForm, oneTapPrompt]) {
      assert.match(source, /href="\/terms"/u);
      assert.match(source, /href="\/privacy"/u);
    }
    assert.match(oneTapPrompt, /Continuing creates a Perfume Aura account/u);
  });

  it("handles Google sign-in errors instead of failing silently", async () => {
    const [google, button, oneTapPrompt, fallback, client, signInPage] = await Promise.all([
      readFile(new URL("./google-identity.ts", import.meta.url), "utf8"),
      readFile(new URL("../components/google-sign-in-button.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/google-one-tap-prompt.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/google-one-tap-fallback.tsx", import.meta.url), "utf8"),
      readFile(new URL("./customer-auth-client.ts", import.meta.url), "utf8"),
      readFile(new URL("../app/account/sign-in/page.tsx", import.meta.url), "utf8"),
    ]);

    // One module signs in for both; each hands it what to do with a refusal.
    assert.match(google, /\.\.\.customerGoogleAuthFetchOptions\(\{\s*isActive: \(\) => current === handlers,/u);
    for (const source of [button, oneTapPrompt]) {
      assert.match(source, /openGoogleIdentity\(clientId, handlers\)/u);
      assert.match(source, /onLinkRequired: \(href: string\) => router\.push\(href\)/u);
      assert.match(source, /closeGoogleIdentity\(handlers\)/u);
    }
    assert.match(button, /onFailure: setError/u);
    assert.match(oneTapPrompt, /onFailure: showFallback/u);
    for (const source of [button, fallback]) assert.match(source, /<Alert variant="destructive">/u);
    assert.match(client, /export \{ customerGoogleAuthFetchOptions \} from "\.\/customer-auth-google-errors"/u);
    // The shell imports the prompt statically; its fallback and error copy load on demand.
    assert.match(oneTapPrompt, /dynamic\(\(\) =>\s*import\("\.\/google-one-tap-fallback"\)/u);
    assert.doesNotMatch(oneTapPrompt, /^import .*(google-identity|google-sign-in-button|customer-auth-google-errors|customer-auth-client)/mu);
    assert.match(signInPage, /singleSearchParam\(params\.google\) === customerGoogleLinkRequiredNotice/u);
    // An email code also works for a password account that is not verified yet.
    assert.match(signInPage, /Sign in with an email code or your password\./u);
    assert.match(signInPage, /choose Connect Google in Settings/u);
  });

  // Guard and sign-out behaviour is tested in customer-auth-policy.test.ts;
  // these only pin the wiring the pages and controls depend on.
  it("wires Settings through the tested access resolver", async () => {
    const [settingsPage, controls] = await Promise.all([
      readFile(new URL("../app/account/settings/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/account-settings-controls.tsx", import.meta.url), "utf8"),
    ]);

    assert.match(settingsPage, /export const dynamic = "force-dynamic"/u);
    assert.doesNotMatch(settingsPage, /^import .*@\/lib\/customer-auth["'];?$/mu);
    assert.match(settingsPage, /await resolveCustomerSettingsState\(\{/u);
    assert.match(settingsPage, /if \(state\.kind === "redirect"\) redirect\(state\.href\)/u);
    assert.match(controls, /errorCallbackURL: customerGoogleLinkErrorCallbackURL/u);
    assert.match(controls, /callbackURL: customerGoogleLinkedCallbackURL/u);
    assert.match(controls, /Connect Google/u);
  });

  it("signs out everywhere through the tested sign-out helper", async () => {
    const [client, controls, header] = await Promise.all([
      readFile(new URL("./customer-auth-client.ts", import.meta.url), "utf8"),
      readFile(new URL("../components/account-settings-controls.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/customer-header-navigation.tsx", import.meta.url), "utf8"),
    ]);

    assert.match(client, /signOutCustomerWith\(\s*\(\) => customerAuthClient\.signOut\(\),\s*currentCustomerSilentSignInBrowser\(\),/u);
    for (const source of [controls, header]) {
      assert.match(source, /signOutCustomer\(\)/u);
      assert.doesNotMatch(source, /customerAuthClient\.signOut\(/u);
    }
  });

  it("finishes a password reset without leaving the token in the address", async () => {
    const [page, form] = await Promise.all([
      readFile(new URL("../app/account/recover/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/reset-password-form.tsx", import.meta.url), "utf8"),
    ]);
    assert.match(page, /if \(!enabled\) notFound\(\);/u);
    assert.match(page, /<ResetPasswordForm token=\{token\} \/>/u);
    assert.match(page, /referrer: "no-referrer"/u);
    assert.match(form, /history\.replaceState\(window\.history\.state, "", recoverPath\)/u);
    assert.doesNotMatch(form, /^import .*customer-auth-client/mu);
  });

  it("deletes an account only after the emailed page asks again", async () => {
    const [page, form] = await Promise.all([
      readFile(new URL("../app/account/delete/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/delete-account-form.tsx", import.meta.url), "utf8"),
    ]);
    assert.match(page, /if \(!isCustomerAuthEnabled\(\)\) notFound\(\);/u);
    assert.match(page, /referrer: "no-referrer"/u);
    assert.match(page, /await import\("@\/lib\/customer-auth"\)/u);
    assert.match(form, /history\.replaceState\(window\.history\.state, "", "\/account\/delete"\)/u);
    assert.match(form, /onClick=\{confirm\}/u);
  });

  it("closes the header account menu on Escape, outside presses and navigation", async () => {
    const header = await readFile(
      new URL("../components/customer-header-navigation.tsx", import.meta.url),
      "utf8",
    );
    assert.match(header, /event\.key !== "Escape"/u);
    assert.match(header, /querySelector\("summary"\)\?\.focus\(\)/u);
    assert.match(header, /addEventListener\("pointerdown", closeOutside\)/u);
    assert.match(header, /\}, \[pathname\]\);/u);
  });

  it("opens on the owner's orders and links to addresses and settings", async () => {
    const [accountPage, sections, ordersPage, header] = await Promise.all([
      readFile(new URL("../app/account/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/account-page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/account/orders/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/customer-header-navigation.tsx", import.meta.url), "utf8"),
    ]);

    assert.match(accountPage, /session\.user\.name/u);
    assert.match(accountPage, /\{session\.user\.email\}/u);
    for (const href of ["/account/orders", "/account/delivery", "/account/settings"]) {
      assert.match(accountPage, new RegExp(`sectionLink\\("${href}"`, "u"));
      assert.match(sections, new RegExp(`\\["${href}", "`, "u"));
    }
    assert.match(sections, /aria-current=\{section === href \? "page" : undefined\}/u);
    assert.ok(accountPage.indexOf("<OrderList") < accountPage.indexOf("<address"));
    // Better Auth and the database stay unloaded while accounts are off.
    assert.doesNotMatch(accountPage, /^import .*@\/lib\/(?:customer-auth|customer-orders|customer-addresses)["'];?$/mu);
    assert.match(ordersPage, /href="\/account\/sign-in\?callbackURL=%2Faccount%2Forders"/u);
    assert.match(header, /href=\{signInHref\}/u);
    assert.doesNotMatch(header, /href="\/account\/sign-in"/u);
  });
});
