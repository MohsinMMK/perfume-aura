import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveSmtp, type SmtpEnvironment, type SmtpProblem } from "./smtp-policy";

const valid: SmtpEnvironment = {
  host: "smtp.resend.com",
  port: "465",
  secure: "true",
  user: "resend",
  password: "not-a-real-secret",
  from: "Perfume Aura <orders@perfumeaura.com>",
};

function problem(change: Partial<SmtpEnvironment>): SmtpProblem | null {
  const result = resolveSmtp({ ...valid, ...change });
  return result.ok ? null : result.problem;
}

describe("approved SMTP settings", () => {
  it("accepts each approved provider with its certificate checked", () => {
    for (const host of ["smtp.hostinger.com", "smtp.resend.com", "smtp-relay.brevo.com"]) {
      const result = resolveSmtp({ ...valid, host });
      assert.ok(result.ok, host);
      assert.equal(result.value.options.tls.servername, host);
      assert.equal(result.value.options.tls.rejectUnauthorized, true);
      assert.equal(result.value.options.secure, true);
    }
    const startTls = resolveSmtp({ ...valid, port: "587", secure: "false" });
    assert.ok(startTls.ok);
    assert.equal(startTls.value.options.requireTLS, true);
  });

  it("refuses other hosts, ports and unencrypted settings", () => {
    assert.equal(problem({ host: "smtp.example.com" }), "host");
    assert.equal(problem({ host: "smtp.resend.com.evil.example" }), "host");
    assert.equal(problem({ port: "25", secure: "false" }), "port");
    assert.equal(problem({ secure: "false" }), "secure");
    assert.equal(problem({ port: "587" }), "secure");
    assert.equal(problem({ password: "" }), "incomplete");
  });

  it("sends only from one mailbox on our own domain", () => {
    assert.equal(problem({ from: "orders@perfumeaura.com" }), null);
    for (const from of [
      "orders@example.com",
      "orders@perfumeaura.com.evil.example",
      "Perfume Aura <orders@evil.example>",
      "a@evil.example, b@perfumeaura.com",
      "orders@perfumeaura.com\r\nBcc: x@evil.example",
    ]) assert.equal(problem({ from }), "from", from);
  });
});
