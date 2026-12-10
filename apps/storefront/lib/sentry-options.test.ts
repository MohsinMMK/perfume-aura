import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, describe, it } from "node:test";
import * as Sentry from "@sentry/nextjs";
import {
  sanitizeSentryBreadcrumb,
  sanitizeSentryEvent,
  sanitizeSentryLog,
  sanitizeSentrySpan,
} from "./observability";
import { createStorefrontSentryOptions } from "./sentry-options";

// Built at runtime so captured source context lines cannot contain them.
const privateValue = (label: string): string => `${label}-${randomUUID()}`;
const markers = {
  body: privateValue("body"),
  cookie: privateValue("cookie"),
  email: `${privateValue("email")}@example.com`,
  header: privateValue("header"),
  logDetail: privateValue("log"),
  path: privateValue("path"),
  query: privateValue("query"),
  queryParameter: privateValue("parameter"),
  responseCookie: privateValue("response"),
  variable: privateValue("variable"),
};

const envelopes: unknown[][] = [];
const client = Sentry.init({
  ...createStorefrontSentryOptions({
    // The transport below replaces all network delivery.
    dsn: "https://public@sentry.invalid/1",
    sampleRate: "1",
  }),
  transport: () => ({
    send: async (envelope: unknown) => {
      envelopes.push((envelope as [unknown, unknown[]])[1]);
      return {};
    },
    flush: async () => true,
  }),
});

after(async () => {
  await client?.close(1_000);
});

describe("storefront Sentry collection limits", () => {
  it("turns off every private data category", () => {
    assert.deepEqual(client?.getDataCollectionOptions(), {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 5,
    });
  });

  it("sends nothing private from an authenticated request", async () => {
    // Stands in for the local-variables integration, which is off by default.
    client?.addEventProcessor((event) => {
      for (const exception of event.exception?.values ?? []) {
        for (const frame of exception.stacktrace?.frames ?? []) {
          frame.vars = { input: markers.variable };
        }
      }
      return event;
    });

    let received = "";
    const server = createServer((request, response) => {
      Sentry.withIsolationScope((scope) => {
        // Sentry's request capture stores this on the scope. It is set here so
        // the test does not depend on which HTTP hooks this process installed.
        scope.setSDKProcessingMetadata({
          normalizedRequest: {
            method: "POST",
            url: `http://127.0.0.1${request.url}`,
            headers: { "x-request-note": markers.header },
            cookies: { preference: markers.cookie },
            data: markers.body,
            query_string: `q=${markers.query}`,
          },
        });
        scope.setUser({ id: "user-42", email: markers.email });
        // Mirrors the span Next.js opens in base-server.js; Sentry does not
        // filter the raw query string in its http.target attribute.
        Sentry.startSpanManual(
          {
            name: `POST ${request.url}`,
            attributes: {
              "next.span_type": "BaseServer.handleRequest",
              "http.method": "POST",
              "http.target": request.url,
              "http.response.header.set_cookie": `preference=${markers.responseCookie}`,
            },
          },
          async (span) => {
            for await (const chunk of request) received += String(chunk);
            const error = new Error(
              `Failed query: select $1\nparams: ${markers.queryParameter}`,
            );
            // recordSpanError in Next.js copies the message like this.
            span.setStatus({ code: 2, message: error.message });
            Sentry.captureException(error);
            Sentry.logger.error("test.handled_error", {
              area: "test",
              detail: markers.logDetail,
            });
            response.setHeader(
              "set-cookie",
              `preference=${markers.responseCookie}`,
            );
            response.end(() => span.end());
          },
        );
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const { port } = server.address() as AddressInfo;
      const body = JSON.stringify({ note: markers.body });
      const response = await fetch(
        `http://127.0.0.1:${port}/reset/${markers.path}?q=${markers.query}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${markers.header}`,
            cookie: `preference=${markers.cookie}`,
            // Not on the SDK's own list of sensitive header names.
            "x-request-note": markers.header,
            "content-type": "application/json",
          },
          body,
        },
      );
      await response.text();
      assert.equal(received, body);
      await Sentry.flush(2_000);
    } finally {
      server.close();
    }

    const items = envelopes.flat() as [{ type: string }, unknown][];
    const types = new Set(items.map(([header]) => header.type));
    for (const type of ["span", "event", "log"]) {
      assert.ok(types.has(type), `expected a ${type} envelope`);
    }
    assert.ok(!types.has("transaction"), "spans must be streamed");
    const payload = JSON.stringify(items);
    assert.match(payload, /BaseServer\.handleRequest/);
    assert.match(payload, /"area"/);
    for (const [label, marker] of Object.entries(markers)) {
      assert.ok(!payload.includes(marker), `${label} reached Sentry`);
    }
  });

  it("drops unlisted span attributes and cleans the ones it keeps", () => {
    const span = sanitizeSentrySpan({
      trace_id: "trace",
      span_id: "span",
      start_timestamp: 0,
      status: "ok",
      is_segment: true,
      name: "GET /orders?email=owner@example.com",
      attributes: {
        "http.request.body.data": "private",
        "http.request.header.cookie": ["private"],
        "http.response.status_code": 200,
        "http.route": "/orders/[id]",
        "http.target": "/orders?email=owner@example.com",
        "sentry.segment.name": "GET /orders?email=owner@example.com",
        "sentry.status.message": "private",
        "url.query": "private",
        "user.email": "owner@example.com",
        "user.id": "user-42",
        "a.future.attribute": "private",
      },
    });
    assert.equal(span.name, "GET /orders");
    assert.deepEqual(span.attributes, {
      "http.response.status_code": 200,
      "http.route": "/orders/[id]",
      "http.target": "/orders",
      "sentry.segment.name": "GET /orders",
      "user.id": "user-42",
    });
  });

  it("never returns the original span when cleaning fails", () => {
    const span = sanitizeSentrySpan({
      name: undefined,
      attributes: { "user.email": "owner@example.com" },
    } as unknown as Parameters<typeof sanitizeSentrySpan>[0]);
    assert.deepEqual(span.attributes, {});
    assert.equal(span.name, "[redacted]");
  });

  it("removes database values and element labels from span names", () => {
    const base = {
      trace_id: "trace",
      span_id: "span",
      start_timestamp: 0,
      status: "ok",
      is_segment: false,
    } as const;
    assert.equal(
      sanitizeSentrySpan({
        ...base,
        name: "select * from x where y = 'private'",
        attributes: { "db.system.name": "postgresql" },
      }).name,
      "select * from x where y = ?",
    );
    assert.equal(
      sanitizeSentrySpan({
        ...base,
        name: 'main > button.edit[aria-label="Edit A Customer"]',
        attributes: {},
      }).name,
      "main > button.edit",
    );
  });

  it("keeps only known log attributes", () => {
    const log = sanitizeSentryLog({
      level: "error",
      message: "failed for owner@example.com",
      attributes: {
        area: "orders",
        "sentry.message.parameter.0": "private",
        "user.email": "owner@example.com",
      },
    });
    assert.equal(String(log.message), "failed for [redacted-email]");
    assert.deepEqual(log.attributes, { area: "orders" });
  });

  it("cleans error event locations and navigation breadcrumbs", () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      transaction: "GET /orders?email=owner@example.com",
      contexts: {
        nextjs: { request_path: "/orders?email=owner@example.com" },
        trace: {
          trace_id: "trace",
          span_id: "span",
          data: { "http.target": "/orders?email=owner@example.com" },
        },
      },
    });
    assert.equal(event.transaction, "GET /orders");
    assert.equal(event.contexts?.nextjs?.request_path, "/orders");
    assert.equal(event.contexts?.trace?.trace_id, "trace");
    assert.equal(event.contexts?.trace?.data, undefined);

    const breadcrumb = sanitizeSentryBreadcrumb({
      category: "navigation",
      data: { from: "/a?email=x", to: "/b?email=y" },
    });
    assert.deepEqual(breadcrumb?.data, { from: "/a", to: "/b" });
  });
});
