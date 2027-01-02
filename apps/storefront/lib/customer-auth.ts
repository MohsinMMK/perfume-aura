import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getIP, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, oneTap } from "better-auth/plugins";
import {
  db,
  storefrontAccount,
  storefrontRateLimit,
  storefrontSession,
  storefrontUser,
  storefrontVerification,
} from "@perfume-aura/db";
import {
  createLazyCustomerAuthSingleton,
  customerAccountLinkingPolicy,
  customerAuthProviderReadiness,
  customerDeletionEmailUrl,
  resolveCustomerAuthBaseUrl,
  resolveCustomerAuthSecret,
  resolveCustomerAuthTrustedOrigins,
  resolveCustomerGoogleProviderOptions,
  validateCustomerUserInfo,
} from "./customer-auth-policy";
import { claimAccountEmail } from "./customer-email-allowance";
import { sendCustomerAuthEmail, sendCustomerSignInCode } from "./customer-mail";
import {
  closedCustomerCodePaths,
  closedCustomerPasswordPaths,
  customerEmailLimitCode,
  customerSignInCodeLength,
  customerSignInCodeMinutes,
} from "./customer-sign-in-code";

function buildCustomerAuth() {
  const providerReadiness = customerAuthProviderReadiness();
  const google = resolveCustomerGoogleProviderOptions();
  const socialProviders = google ? { google } : {};
  const secret = resolveCustomerAuthSecret();

  /** Sends nothing over the daily limit. The page's answer stays the same, so it never tells who has an account. */
  async function sendAccountEmail(
    request: Request | undefined,
    message: Parameters<typeof sendCustomerAuthEmail>[0],
  ): Promise<void> {
    if (await claimAccountEmail(request ? getIP(request, {}) : null, secret)) {
      await sendCustomerAuthEmail(message);
    }
  }

  return betterAuth({
    appName: "Perfume Aura Customer",
    basePath: "/api/customer-auth",
    baseURL: resolveCustomerAuthBaseUrl(),
    trustedOrigins: [...resolveCustomerAuthTrustedOrigins()],
    secret,
    disabledPaths: [...closedCustomerCodePaths, ...closedCustomerPasswordPaths],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: storefrontUser,
        session: storefrontSession,
        account: storefrontAccount,
        verification: storefrontVerification,
        rateLimit: storefrontRateLimit,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }, request) =>
        sendAccountEmail(request, { to: user.email, actionUrl: url, purpose: "reset" }),
    },
    socialProviders,
    account: {
      encryptOAuthTokens: true,
      // Google is not a trusted provider: see customerAccountLinkingPolicy.
      accountLinking: {
        ...customerAccountLinkingPolicy,
        disableImplicitLinking: true,
      },
    },
    user: {
      // Refuses an unverified Google identity before any row is written.
      validateUserInfo: validateCustomerUserInfo,
      deleteUser: {
        enabled: true,
        deleteTokenExpiresIn: 60 * 60,
        // The hook below has already taken this email from the allowance.
        sendDeleteAccountVerification: ({ user, url }) =>
          sendCustomerAuthEmail({
            to: user.email,
            actionUrl: customerDeletionEmailUrl(url),
            purpose: "delete",
          }),
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "rateLimit",
      window: 60,
      max: 100,
      customRules: {
        // Every page asks whether the visitor is signed in. It is a read that
        // tells a stranger nothing, and counting it wrote a row per page view
        // and locked out people who share an address.
        "/get-session": false,
        "/sign-in/email": { window: 60, max: 5 },
        // Each code is an email, and the mail plan has a daily limit.
        "/email-otp/send-verification-otp": { window: 60 * 10, max: 6 },
        "/sign-in/email-otp": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 3 },
        "/reset-password": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
        "/update-user": { window: 60, max: 10 },
        "/delete-user": { window: 60, max: 3 },
        "/sign-in/social": { window: 60, max: 10 },
        "/one-tap/callback": { window: 60, max: 10 },
      },
    },
    hooks: {
      // Said before a code or deletion link is made, so the page can tell the
      // customer: Better Auth hides an error raised while sending.
      before: createAuthMiddleware(async (context) => {
        const isCode = context.path === "/email-otp/send-verification-otp" && context.body?.type === "sign-in";
        // With a token the request confirms a link, and signed out it is refused: neither sends an email.
        const isDeletionLink = context.path === "/delete-user" && !context.body?.token
          && Boolean(await getSessionFromCtx(context));
        if (!isCode && !isDeletionLink) return;
        const headers = context.request ?? context.headers;
        if (await claimAccountEmail(headers ? getIP(headers, {}) : null, secret)) return;
        throw new APIError("TOO_MANY_REQUESTS", {
          code: customerEmailLimitCode,
          message: "Account emails reached today's limit.",
        });
      }),
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      freshAge: 60 * 60,
    },
    advanced: {
      cookiePrefix: "pa_customer",
      useSecureCookies: process.env.NODE_ENV === "production",
      disableCSRFCheck: false,
      disableOriginCheck: false,
      crossSubDomainCookies: { enabled: false },
    },
    plugins: [
      emailOTP({
        otpLength: customerSignInCodeLength,
        expiresIn: customerSignInCodeMinutes * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp, type }) => {
          // The endpoint also accepts code types whose routes are closed above.
          if (type !== "sign-in") return;
          await sendCustomerSignInCode({ to: email, code: otp });
        },
      }),
      ...(providerReadiness.google ? [oneTap()] : []),
      nextCookies(),
    ],
  });
}

/**
 * Better Auth is built once per server process on first use. Callers keep
 * calling `createCustomerAuth()`; the disabled API route still returns 404
 * before importing this module.
 */
const customerAuth = createLazyCustomerAuthSingleton(buildCustomerAuth);

export function createCustomerAuth() {
  return customerAuth();
}
