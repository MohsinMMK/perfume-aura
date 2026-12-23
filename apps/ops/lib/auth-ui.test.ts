import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  INVALID_RESET_LINK_MESSAGE,
  requestResetErrorMessage,
  resetPasswordErrorMessage,
  signInErrorMessage,
  signInNetworkErrorMessage,
  twoFactorErrorMessage,
} from "./auth-ui";

describe("sign-in error presentation", () => {
  it("keeps credential errors generic", () => {
    assert.equal(
      signInErrorMessage({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" }),
      "Invalid email or password",
    );
    assert.equal(
      signInErrorMessage({ status: 400, message: "Invalid credentials" }),
      "Invalid email or password",
    );
  });

  it("identifies server, database, and network outages", () => {
    const expected =
      "Sign-in service is temporarily unavailable. Try again.";

    assert.equal(signInErrorMessage({ status: 500 }), expected);
    assert.equal(
      signInErrorMessage({ code: "SERVICE_UNAVAILABLE", status: 400 }),
      expected,
    );
    assert.equal(
      signInErrorMessage({ message: "TypeError: fetch failed" }),
      expected,
    );
    assert.equal(signInNetworkErrorMessage(), expected);
  });
});

describe("too many tries", () => {
  it("says to wait instead of blaming the password, the code or the link", () => {
    const limited = { status: 429, message: "Too many requests. Please try again later." };
    for (const message of [
      signInErrorMessage(limited),
      twoFactorErrorMessage(limited),
      resetPasswordErrorMessage(limited),
      requestResetErrorMessage(limited),
    ]) {
      assert.match(message, /Wait a minute/);
    }
  });
});

describe("sign-in codes", () => {
  it("answers each refusal in plain words, never the library's", () => {
    const cases = {
      INVALID_CODE: /did not work/,
      INVALID_BACKUP_CODE: /recovery code did not work/,
      ACCOUNT_TEMPORARILY_LOCKED: /Wait 15 minutes/,
      TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: /sign in again/,
      INVALID_TWO_FACTOR_COOKIE: /sign in again/,
    };
    for (const [code, expected] of Object.entries(cases)) {
      const message = twoFactorErrorMessage({ code, status: 401, message: "Library words" });
      assert.match(message, expected);
      assert.doesNotMatch(message, /Library/);
    }
    assert.match(twoFactorErrorMessage({ status: 500 }), /unavailable/);
  });
});

describe("asking for a reset link", () => {
  it("never says a link is coming when the request failed", () => {
    for (const error of [{ status: 500 }, { status: 0 }, null]) {
      assert.match(requestResetErrorMessage(error), /could not ask for a link/);
    }
  });
});

describe("saving a new password", () => {
  it("blames the link only when the link is the problem", () => {
    assert.equal(
      resetPasswordErrorMessage({ status: 400, code: "INVALID_TOKEN" }),
      INVALID_RESET_LINK_MESSAGE,
    );
    assert.doesNotMatch(resetPasswordErrorMessage({ status: 503 }), /link/);
  });
});
