import { randomBytes } from "node:crypto";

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
 * Google provider settings. `requireEmailVerification` refuses a session to
 * a Google identity whose email Google has not verified; `select_account`
 * lets a customer pick the right Google account when connecting it.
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
