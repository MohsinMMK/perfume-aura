import { createHash, timingSafeEqual } from "node:crypto";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function isAuthorizedMaintenanceRequest(
  headers: Headers,
  secret: string | undefined = process.env.STOREFRONT_MAINTENANCE_SECRET,
): boolean {
  if (!secret || secret.length < 32) return false;
  const supplied = headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  // Fixed-length digests keep the comparison constant-time and never throw on
  // multi-byte input whose UTF-16 length matches the secret.
  return timingSafeEqual(sha256(supplied), sha256(secret));
}
