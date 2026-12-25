import { getEmbeddedBuildSourceCommit } from "./build-version";

const HEALTH_HEADERS = {
  "cache-control": "no-store",
  "content-type": "application/json",
} as const;

export function healthResponse(
  status: number,
  body: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), { status, headers: HEALTH_HEADERS });
}

export function versionResponse(
  readCommit: () => string = getEmbeddedBuildSourceCommit,
): Response {
  try {
    return healthResponse(200, { status: "ok", commit: readCommit() });
  } catch {
    console.error("[storefront/health/version] build identity unavailable");
    return healthResponse(503, { status: "unavailable" });
  }
}
