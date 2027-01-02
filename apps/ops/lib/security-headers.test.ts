import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { config, proxy } from "../proxy";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

const page = (path: string, cookie?: string) => new NextRequest(`https://app.perfumeaura.com${path}`, {
  headers: cookie ? { cookie } : {},
});

describe("security headers", () => {
  it("sends the transport and framing headers on every response", () => {
    const headers = new Map(securityHeaders(false).map(({ key, value }) => [key, value]));
    assert.equal(headers.get("Strict-Transport-Security"), "max-age=31536000; includeSubDomains");
    assert.equal(headers.get("X-Frame-Options"), "DENY");
    assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(headers.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=()");
    assert.equal(securityHeaders(true).some(({ key }) => key === "Strict-Transport-Security"), false);
  });

  it("never allows inline scripts without a nonce", () => {
    const policy = contentSecurityPolicy(false, "abc");
    assert.match(policy, /default-src 'self'/);
    assert.match(policy, /frame-ancestors 'none'/);
    assert.match(policy, /script-src 'self' 'nonce-abc' https:\/\/static\.cloudflareinsights\.com;/);
    assert.match(policy, /connect-src[^;]+https:\/\/\*\.posthog\.com/);
    assert.match(policy, /connect-src[^;]+https:\/\/\*\.ingest\.sentry\.io/);
    assert.match(policy, /upgrade-insecure-requests/);
    assert.match(contentSecurityPolicy(false), /script-src 'self' https:/);
    assert.match(contentSecurityPolicy(true), /'unsafe-eval'/);
    assert.doesNotMatch(contentSecurityPolicy(true), /upgrade-insecure-requests/);
  });

  it("gives each page load its own nonce, and passes it to the renderer", () => {
    const [first, second] = [proxy(page("/login")), proxy(page("/login"))];
    const policy = first.headers.get("content-security-policy");
    assert.match(policy ?? "", /'nonce-[A-Za-z0-9+/=]{40,}'/);
    assert.notEqual(policy, second.headers.get("content-security-policy"));
    assert.equal(first.headers.get("x-middleware-request-content-security-policy"), policy);
    assert.equal(proxy(page("/dashboard")).headers.get("location"), "https://app.perfumeaura.com/login?next=%2Fdashboard");
  });

  it("covers every page and leaves the API and files alone", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/", "/login", "/commerce/orders/PA-1", "/series"]) assert.match(path, matcher);
    for (const path of ["/api/health/live", "/_next/static/a.js", "/favicon.ico"]) assert.doesNotMatch(path, matcher);
  });
});
