import { randomBytes } from "node:crypto";
import { customerGoogleEmailNotVerifiedCode } from "./customer-auth-google-errors";

type CustomerAuthEnvironment = Record<string, string | undefined> & {
  CUSTOMER_AUTH_SECRET?: string;
  CUSTOMER_AUTH_URL?: string;
  CUSTOMER_GOOGLE_CLIENT_ID?: string;
  CUSTOMER_GOOGLE_CLIENT_SECRET?: string;
  STOREFRONT_CUSTOMER_AUTH_ENABLED?: string;
  STOREFRONT_URL?: string;
  NEXT_PHASE?: string;
  NODE_ENV?: string;
};

const productionBuildPhase = "phase-production-build";

export function isCustomerAuthEnabled(
  environment: CustomerAuthEnvironment = process.env,
): boolean {
  return environment.STOREFRONT_CUSTOMER_AUTH_ENABLED === "true";
}

export function resolveCustomerAuthBaseUrl(
  environment: CustomerAuthEnvironment = process.env,
): string {
  const candidate =
    environment.CUSTOMER_AUTH_URL ??
    environment.STOREFRONT_URL ??
    (environment.NEXT_PHASE === productionBuildPhase
      ? "https://perfumeaura.com"
      : undefined);
  if (!candidate) {
    throw new Error("CUSTOMER_AUTH_URL is required for customer authentication");
  }
  const url = new URL(candidate);
  const localDevelopment =
    environment.NODE_ENV !== "production" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !localDevelopment) {
    throw new Error("CUSTOMER_AUTH_URL must use HTTPS outside local development");
  }
  return url.origin;
}

export function resolveCustomerAuthTrustedOrigins(
  environment: CustomerAuthEnvironment = process.env,
): readonly string[] {
  return [...new Set([
    resolveCustomerAuthBaseUrl(environment),
    environment.STOREFRONT_URL ? new URL(environment.STOREFRONT_URL).origin : undefined,
  ].filter((origin): origin is string => Boolean(origin)))];
}

export function createCustomerAuthSecretResolver(
  generateSecret: () => string = () => randomBytes(32).toString("base64"),
) {
  let buildSecret: string | undefined;
  return (environment: CustomerAuthEnvironment = process.env): string => {
    if (environment.NEXT_PHASE === productionBuildPhase) {
      buildSecret ??= generateSecret();
      return buildSecret;
    }
    const secret = environment.CUSTOMER_AUTH_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error("CUSTOMER_AUTH_SECRET must be at least 32 characters");
    }
    return secret;
  };
}

export const resolveCustomerAuthSecret = createCustomerAuthSecretResolver();

export function customerAuthProviderReadiness(
  environment: CustomerAuthEnvironment = process.env,
): Readonly<{ google: boolean }> {
  return {
    google: Boolean(
      environment.CUSTOMER_GOOGLE_CLIENT_ID?.trim() &&
      environment.CUSTOMER_GOOGLE_CLIENT_SECRET?.trim(),
    ),
  };
}

export function resolveCustomerGoogleClientId(
  environment: CustomerAuthEnvironment = process.env,
): string | null {
  if (!customerAuthProviderReadiness(environment).google) return null;
  return environment.CUSTOMER_GOOGLE_CLIENT_ID?.trim() || null;
}

export function normalizeCustomerCallbackURL(value: string | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/account";
  }
  try {
    const base = new URL("https://perfumeaura.com");
    const resolved = new URL(value, base);
    return resolved.origin === base.origin
      ? `${resolved.pathname}${resolved.search}${resolved.hash}`
      : "/account";
  } catch {
    return "/account";
  }
}

/**
 * Sends the verification link back to sign-in instead of straight to the page
 * the customer wanted. Verifying does not sign anyone in, and Better Auth
 * reports an expired link as `?error=` on this address, so sign-in is the one
 * page that can explain both. The wanted page travels along as `callbackURL`.
 */
export function customerVerificationEmailUrl(value: string): string {
  const url = new URL(value);
  const destination = normalizeCustomerCallbackURL(url.searchParams.get("callbackURL") ?? undefined);
  const signIn = new URLSearchParams({ verification: "done" });
  if (destination !== "/account" && destination !== "/") signIn.set("callbackURL", destination);
  url.searchParams.set("callbackURL", `/account/sign-in?${signIn.toString()}`);
  return url.toString();
}

/**
 * Points the deletion email at a page that asks once more. Better Auth's own
 * link answers a signed-out or late click with raw JSON.
 */
export function customerDeletionEmailUrl(value: string): string {
  const url = new URL(value);
  const page = new URL("/account/delete", url.origin);
  page.searchParams.set("token", url.searchParams.get("token") ?? "");
  return page.toString();
}

/**
 * Google provider settings. `select_account` lets a customer pick the right
 * Google account when connecting it. `requireEmailVerification` is a second
 * line behind `validateCustomerUserInfo`, which refuses an unverified Google
 * identity before Better Auth writes any user or account row.
 */
export function resolveCustomerGoogleProviderOptions(
  environment: CustomerAuthEnvironment = process.env,
) {
  if (!customerAuthProviderReadiness(environment).google) return null;
  return {
    clientId: (environment.CUSTOMER_GOOGLE_CLIENT_ID as string).trim(),
    clientSecret: (environment.CUSTOMER_GOOGLE_CLIENT_SECRET as string).trim(),
    prompt: "select_account",
    requireEmailVerification: true,
  } as const;
}

type CustomerUserInfoValidation = Readonly<{
  user: Readonly<{ emailVerified?: unknown }>;
  source: Readonly<{
    method: string;
    action?: string;
    oauth?: Readonly<{ providerId: string }> | undefined;
  }>;
}>;

/**
 * Better Auth `user.validateUserInfo` gate. It runs before a user is created,
 * before an account is linked, and on every returning Google sign-in.
 *
 * Without it, an unverified Google identity for someone else's email creates
 * an unverified user and account and sends that person a verification email;
 * once they click it, the attacker's Google account signs in as them. Only an
 * identity Google itself marks verified gets past this gate.
 */
export function validateCustomerUserInfo({
  user,
  source,
}: CustomerUserInfoValidation): { error: string; errorDescription: string } | undefined {
  if (source.method !== "oauth" || source.oauth?.providerId !== "google") return undefined;
  if (user.emailVerified === true || user.emailVerified === "true") return undefined;
  return {
    error: customerGoogleEmailNotVerifiedCode,
    errorDescription: "Google has not verified this email address.",
  };
}

/**
 * Google is deliberately not a trusted provider. Implicit linking is off, so
 * trust would only let an unverified Google email be connected explicitly.
 */
export const customerAccountLinkingPolicy = {
  enabled: true,
  disableImplicitLinking: true,
  requireLocalEmailVerified: true,
  allowDifferentEmails: false,
  allowUnlinkingAll: false,
  updateUserInfoOnLink: false,
} as const;

/**
 * Returns a lazily built singleton. A factory that throws (for example a
 * missing secret) is not cached, so the next request retries.
 */
export function createLazyCustomerAuthSingleton<T>(factory: () => T): () => T {
  let instance: { value: T } | undefined;
  return () => {
    instance ??= { value: factory() };
    return instance.value;
  };
}

export function customerSignInHref(callbackURL: string): string {
  const normalized = normalizeCustomerCallbackURL(callbackURL);
  return normalized === "/account"
    ? "/account/sign-in"
    : `/account/sign-in?callbackURL=${encodeURIComponent(normalized)}`;
}
