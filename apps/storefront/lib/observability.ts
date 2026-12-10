import type {
  Breadcrumb,
  BrowserOptions,
  ErrorEvent,
  Log,
} from "@sentry/nextjs";
import type { CaptureResult, Properties } from "posthog-js";

type SentrySpan = Parameters<
  NonNullable<BrowserOptions["beforeSendSpan"]>
>[0];

const sensitiveKeyPattern =
  /(address|authorization|city|cookie|courier|email|name|password|phone|pin|postal|query|recipient|search|secret|state|token|tracking)/i;
const urlPropertyPattern = /(current_url|referrer|url)$/i;
const referrerPropertyPattern = /referrer$/i;
const opaquePathSegmentPattern =
  /\/(?:[0-9a-f]{8}-[0-9a-f-]{27,}|[A-Za-z0-9_-]{24,})(?=\/|$)/gi;

const navigationPropertyPattern = /^(?:from|to)$/;
const domAttributePattern = /\[[\w-]+="[^"]*"\]/g;
const pathOrUrlPattern = /(^|[\s("'=])((?:https?:\/)?\/[^\s"')]*)/gi;
const spanUrlKeys = new Set([
  "http.target",
  "http.url",
  "url.full",
  "url.path",
]);
// Anything not listed is dropped, so attributes added by a future SDK or Next.js
// release stay private until reviewed here.
const spanAttributeKeys = new Set([
  ...spanUrlKeys,
  "db.collection.name",
  "db.operation.name",
  "db.system.name",
  "error.type",
  "http.method",
  "http.request.method",
  "http.response.body.size",
  "http.response.status_code",
  "http.route",
  "http.status_code",
  "network.protocol.name",
  "network.protocol.version",
  "server.address",
  "url.scheme",
  "url.template",
  "user.id",
]);
const spanAttributePrefixes = [
  "browser.web_vital.",
  "code.",
  "next.",
  "sentry.",
];
const logAttributeKeys = new Set(["area", "error_type", "user.id"]);
// Error and log text copied into attributes can contain submitted values.
const freeTextAttributePattern = /^sentry\.(?:message|status\.message)/;

export function parseObservabilitySampleRate(
  value: string | undefined,
  fallback = 0.1,
): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1
    ? parsed
    : fallback;
}

export function sanitizeObservabilityUrl(value: string): string {
  try {
    const url = new URL(value, "https://observability.invalid");
    const sanitizedPath = url.pathname.replace(
      opaquePathSegmentPattern,
      "/[redacted]",
    );
    return url.origin === "https://observability.invalid"
      ? sanitizedPath
      : `${url.origin}${sanitizedPath}`;
  } catch {
    return value.split(/[?#]/, 1)[0] ?? "[redacted-url]";
  }
}

export function sanitizeReferrerDomain(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return "[redacted-referrer]";
  }
}

export function redactSensitiveText(value: string): string {
  return value
    .replace(
      /postgres(?:ql)?:\/\/[^\s]+/gi,
      "[redacted-database-url]",
    )
    .replace(
      /\b(authorization|cookie|password|secret|token)\s*[:=]\s*[^\s,;]+/gi,
      "$1=[redacted]",
    )
    // DrizzleQueryError appends every bound value to its message.
    .replace(/\bparams:[\s\S]*$/i, "params: [redacted]")
    .replace(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b/gi, "[redacted-email]");
}

function sanitizeSpanText(value: string): string {
  return redactSensitiveText(
    value
      .replace(domAttributePattern, "")
      .replace(
        pathOrUrlPattern,
        (_match, prefix: string, url: string) =>
          `${prefix}${sanitizeObservabilityUrl(url)}`,
      ),
  );
}

function sanitizeSpanValue(key: string, value: unknown): unknown {
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    return spanUrlKeys.has(key)
      ? sanitizeObservabilityUrl(value)
      : sanitizeSpanText(value);
  }
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map(sanitizeSpanText);
  }
  return undefined;
}

/**
 * Must never throw: Sentry sends the original span when this callback fails.
 */
export function sanitizeSentrySpan(span: SentrySpan): SentrySpan {
  try {
    const attributes = span.attributes ?? {};
    const isDatabaseSpan = Object.keys(attributes).some((key) =>
      key.startsWith("db."),
    );
    return {
      ...span,
      name: sanitizeSpanText(
        isDatabaseSpan ? span.name.replace(/'(?:[^']|'')*'/g, "?") : span.name,
      ),
      attributes: Object.fromEntries(
        Object.entries(attributes).flatMap(([key, value]) => {
          const allowed =
            spanAttributeKeys.has(key) ||
            spanAttributePrefixes.some((prefix) => key.startsWith(prefix));
          if (!allowed || freeTextAttributePattern.test(key)) return [];
          const sanitized = sanitizeSpanValue(key, value);
          return sanitized === undefined ? [] : [[key, sanitized]];
        }),
      ),
    };
  } catch {
    return {
      trace_id: span.trace_id,
      parent_span_id: span.parent_span_id,
      span_id: span.span_id,
      name: "[redacted]",
      start_timestamp: span.start_timestamp,
      end_timestamp: span.end_timestamp,
      status: span.status,
      is_segment: span.is_segment,
      attributes: {},
    };
  }
}

export function sanitizeSentryLog(log: Log): Log {
  return {
    ...log,
    message: redactSensitiveText(String(log.message)),
    attributes: Object.fromEntries(
      Object.entries(log.attributes ?? {}).filter(
        ([key]) =>
          logAttributeKeys.has(key) ||
          (key.startsWith("sentry.") && !freeTextAttributePattern.test(key)),
      ),
    ),
  };
}

function sanitizeProperties(properties: Properties): Properties {
  return Object.fromEntries(
    Object.entries(properties).flatMap(([key, value]) => {
      if (sensitiveKeyPattern.test(key)) return [];
      if (referrerPropertyPattern.test(key) && typeof value === "string") {
        return [[key, sanitizeReferrerDomain(value)]];
      }
      if (urlPropertyPattern.test(key) && typeof value === "string") {
        return [[key, sanitizeObservabilityUrl(value)]];
      }
      return [[key, value]];
    }),
  );
}

export function sanitizePostHogCapture(
  captureResult: CaptureResult | null,
): CaptureResult | null {
  if (!captureResult) return null;
  return {
    ...captureResult,
    properties: sanitizeProperties(captureResult.properties),
    ...(captureResult.$set
      ? { $set: sanitizeProperties(captureResult.$set) }
      : {}),
    ...(captureResult.$set_once
      ? { $set_once: sanitizeProperties(captureResult.$set_once) }
      : {}),
  };
}

function sanitizeSentryContexts(
  contexts: ErrorEvent["contexts"],
): ErrorEvent["contexts"] {
  if (!contexts) return contexts;
  const { nextjs, trace, ...rest } = contexts;
  return {
    ...rest,
    // Trace data repeats the root span's unsanitized attributes.
    ...(trace ? { trace: { ...trace, data: undefined } } : {}),
    ...(nextjs
      ? {
          nextjs: {
            ...nextjs,
            request_path:
              typeof nextjs.request_path === "string"
                ? sanitizeObservabilityUrl(nextjs.request_path)
                : undefined,
          },
        }
      : {}),
  };
}

export function sanitizeSentryEvent(event: ErrorEvent): ErrorEvent {
  const sanitizedUserId = event.user?.id;
  return {
    ...event,
    message:
      typeof event.message === "string"
        ? redactSensitiveText(event.message)
        : event.message,
    transaction:
      typeof event.transaction === "string"
        ? sanitizeSpanText(event.transaction)
        : event.transaction,
    contexts: sanitizeSentryContexts(event.contexts),
    exception: event.exception
      ? {
          ...event.exception,
          values: event.exception.values?.map((exceptionValue) => ({
            ...exceptionValue,
            value:
              typeof exceptionValue.value === "string"
                ? redactSensitiveText(exceptionValue.value)
                : exceptionValue.value,
            stacktrace: exceptionValue.stacktrace
              ? {
                  ...exceptionValue.stacktrace,
                  frames: exceptionValue.stacktrace.frames?.map((frame) => ({
                    ...frame,
                    vars: undefined,
                  })),
                }
              : undefined,
          })),
        }
      : undefined,
    request: event.request
      ? {
          ...event.request,
          url:
            typeof event.request.url === "string"
              ? sanitizeObservabilityUrl(event.request.url)
              : event.request.url,
          cookies: undefined,
          data: undefined,
          headers: undefined,
          query_string: undefined,
        }
      : undefined,
    user:
      sanitizedUserId === undefined
        ? undefined
        : { id: String(sanitizedUserId) },
    extra: undefined,
  };
}

export function sanitizeSentryBreadcrumb(
  breadcrumb: Breadcrumb,
): Breadcrumb | null {
  if (
    breadcrumb.category === "console" ||
    breadcrumb.category === "ui.click" ||
    breadcrumb.category === "ui.input"
  ) {
    return null;
  }

  const sanitizedData = breadcrumb.data
    ? Object.fromEntries(
        Object.entries(breadcrumb.data).flatMap(([key, value]) => {
          if (sensitiveKeyPattern.test(key)) return [];
          if (referrerPropertyPattern.test(key) && typeof value === "string") {
            return [[key, sanitizeReferrerDomain(value)]];
          }
          if (
            (urlPropertyPattern.test(key) ||
              navigationPropertyPattern.test(key)) &&
            typeof value === "string"
          ) {
            return [[key, sanitizeObservabilityUrl(value)]];
          }
          return [[key, value]];
        }),
      )
    : undefined;

  return {
    ...breadcrumb,
    message:
      typeof breadcrumb.message === "string"
        ? redactSensitiveText(breadcrumb.message)
        : breadcrumb.message,
    data: sanitizedData,
  };
}
