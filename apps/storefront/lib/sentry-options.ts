import type { BrowserOptions } from "@sentry/nextjs";
import {
  parseObservabilitySampleRate,
  sanitizeSentryBreadcrumb,
  sanitizeSentryEvent,
  sanitizeSentryLog,
  sanitizeSentrySpan,
} from "@/lib/observability";

// Sentry collects every omitted category. Required<> turns a category added by an
// SDK upgrade into a type error.
const dataCollection = {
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
} satisfies Required<NonNullable<BrowserOptions["dataCollection"]>>;

export function createStorefrontSentryOptions({
  dsn,
  sampleRate,
}: {
  dsn: string | undefined;
  sampleRate: string | undefined;
}) {
  const normalizedDsn = dsn?.trim();
  return {
    dsn: normalizedDsn || undefined,
    enabled: Boolean(normalizedDsn),
    environment: process.env.NODE_ENV,
    dataCollection,
    // beforeSendSpan only runs for streamed spans.
    traceLifecycle: "stream",
    tracesSampleRate: parseObservabilitySampleRate(sampleRate),
    beforeSend: (event) => sanitizeSentryEvent(event),
    beforeSendSpan: (span) => sanitizeSentrySpan(span),
    beforeSendLog: (log) => sanitizeSentryLog(log),
    beforeBreadcrumb: (breadcrumb) => sanitizeSentryBreadcrumb(breadcrumb),
  } satisfies BrowserOptions;
}
