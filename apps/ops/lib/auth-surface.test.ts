import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { ownerSetupEmail } from "./owner-setup-policy";

describe("operations sign-in surface", () => {
  it("clearly separates private operations from customer accounts", async () => {
    const [page, form] = await Promise.all([
      readFile(new URL("../app/(auth)/login/page.tsx", import.meta.url), "utf8"),
      readFile(
        new URL("../app/(auth)/login/login-form.tsx", import.meta.url),
        "utf8",
      ),
    ]);

    assert.match(page, /Perfume Aura Operations/u);
    assert.match(page, /For the owner and staff\./u);
    assert.match(page, /Customers sign in on the website/u);
    assert.doesNotMatch(page, /Create account|Register/u);
    assert.match(form, /Forgot password\?/u);
    assert.match(form, /Show password/u);
  });

  it("links to owner sign-up only while the server setting names an address", async () => {
    const [login, signUp] = await Promise.all([
      readFile(new URL("../app/(auth)/login/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/(auth)/sign-up/page.tsx", import.meta.url), "utf8"),
    ]);
    assert.match(login, /\{ownerSetupEmail\(\) \? \(\s*<Link\s+href="\/sign-up"/u);
    assert.match(signUp, /if \(!email\) notFound\(\);/u);

    assert.equal(ownerSetupEmail({}), null);
    assert.equal(ownerSetupEmail({ OPS_OWNER_SETUP_EMAIL: "  " }), null);
    assert.equal(ownerSetupEmail({ OPS_OWNER_SETUP_EMAIL: "a@example.com, b@example.com" }), null);
    assert.equal(ownerSetupEmail({ OPS_OWNER_SETUP_EMAIL: " Owner@Example.com " }), "owner@example.com");
  });
});
