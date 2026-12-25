import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { db, lte, sql, storefrontRateLimit } from "@perfume-aura/db";

type InquirySecurityEnvironment = Record<string, string | undefined> & {
  STOREFRONT_INQUIRY_RATE_LIMIT_SECRET?: string;
  STOREFRONT_INQUIRY_TRUSTED_IP_HEADER?: string;
};

export function resolveInquiryRateLimitSecret(
  environment: InquirySecurityEnvironment = process.env,
): string {
  const secret = environment.STOREFRONT_INQUIRY_RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("Inquiry rate limiting requires a secret of at least 32 characters");
  }
  return secret;
}

export function inquiryRateLimitDigest(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

/**
 * The Caddy edge forwarding header remains untrusted by default. Operators may
 * set one exact header name only after proving the edge removes any
 * client-supplied copy. Invalid or multi-address values are ignored.
 */
export function resolveTrustedInquiryIp(
  headers: Headers,
  environment: InquirySecurityEnvironment = process.env,
): string | null {
  const headerName = environment.STOREFRONT_INQUIRY_TRUSTED_IP_HEADER
    ?.trim()
    .toLowerCase();
  if (!headerName || !/^[a-z0-9-]{1,64}$/.test(headerName)) return null;
  const candidate = headers.get(headerName)?.trim();
  return candidate && !candidate.includes(",") && isIP(candidate) !== 0
    ? candidate
    : null;
}

export function requireTrustedInquiryIp(
  headers: Headers,
  environment: InquirySecurityEnvironment = process.env,
): string {
  const trustedIp = resolveTrustedInquiryIp(headers, environment);
  if (!trustedIp) {
    throw new Error("Inquiry IP rate limiting is not safely configured");
  }
  return trustedIp;
}

/**
 * Counts one use of a fixed window. The row keeps the time its window ends, not
 * the time of the request: Better Auth shares this table and deletes rows whose
 * time is older than its own ten-minute limit, which would restart a longer one.
 */
export async function claimInquiryRateLimit(input: Readonly<{
  key: string;
  limit: number;
  now?: Date;
  windowMilliseconds: number;
}>): Promise<boolean> {
  const now = input.now ?? new Date();
  const nowMilliseconds = now.getTime();
  if (
    !Number.isSafeInteger(nowMilliseconds) ||
    !Number.isSafeInteger(input.limit) ||
    input.limit < 1 ||
    !Number.isSafeInteger(input.windowMilliseconds) ||
    input.windowMilliseconds < 1
  ) {
    throw new Error("Inquiry rate-limit configuration is invalid");
  }
  const windowEnd = nowMilliseconds + input.windowMilliseconds;
  const [claimed] = await db
    .insert(storefrontRateLimit)
    .values({
      id: input.key,
      key: input.key,
      count: 1,
      lastRequest: windowEnd,
    })
    .onConflictDoUpdate({
      target: storefrontRateLimit.key,
      set: {
        count: sql<number>`CASE
          WHEN ${storefrontRateLimit.lastRequest} < ${nowMilliseconds} THEN 1
          ELSE ${storefrontRateLimit.count} + 1
        END`,
        // Moving the end on every claim would let steady traffic keep a key
        // locked forever.
        lastRequest: sql<number>`CASE
          WHEN ${storefrontRateLimit.lastRequest} < ${nowMilliseconds} THEN ${windowEnd}
          ELSE ${storefrontRateLimit.lastRequest}
        END`,
      },
    })
    .returning({ count: storefrontRateLimit.count });
  return Boolean(claimed && claimed.count <= input.limit);
}

/** Counters older than a day are past every window that uses this table. */
export async function deleteExpiredRateLimits(now = new Date()): Promise<number> {
  const result = await db.delete(storefrontRateLimit)
    .where(lte(storefrontRateLimit.lastRequest, now.getTime() - 24 * 60 * 60 * 1_000));
  return result.rowCount ?? 0;
}
