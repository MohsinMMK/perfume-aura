import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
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
  customerVerificationEmailUrl,
  resolveCustomerAuthBaseUrl,
  resolveCustomerAuthSecret,
  resolveCustomerAuthTrustedOrigins,
  resolveCustomerGoogleProviderOptions,
  validateCustomerUserInfo,
} from "./customer-auth-policy";
import { sendCustomerAuthEmail, sendCustomerSignInCode } from "./customer-mail";
import {
  closedCustomerCodePaths,
  customerSignInCodeLength,
  customerSignInCodeMinutes,
} from "./customer-sign-in-code";

function buildCustomerAuth() {
  const providerReadiness = customerAuthProviderReadiness();
  const google = resolveCustomerGoogleProviderOptions();
  const socialProviders = google ? { google } : {};

  return betterAuth({
    appName: "Perfume Aura Customer",
    basePath: "/api/customer-auth",
    baseURL: resolveCustomerAuthBaseUrl(),
    trustedOrigins: [...resolveCustomerAuthTrustedOrigins()],
    secret: resolveCustomerAuthSecret(),
    disabledPaths: [...closedCustomerCodePaths],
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
      disableSignUp: false,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendCustomerAuthEmail({ to: user.email, actionUrl: url, purpose: "reset" });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await sendCustomerAuthEmail({
          to: user.email,
          actionUrl: customerVerificationEmailUrl(url),
          purpose: "verify",
        });
      },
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
        sendDeleteAccountVerification: async ({ user, url }) => {
          await sendCustomerAuthEmail({
            to: user.email,
            actionUrl: customerDeletionEmailUrl(url),
            purpose: "delete",
          });
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "rateLimit",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 3 },
        // Each code is an email, and the mail plan has a daily limit.
        "/email-otp/send-verification-otp": { window: 60 * 10, max: 6 },
        "/sign-in/email-otp": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 3 },
        "/reset-password": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
        "/update-user": { window: 60, max: 10 },
        "/delete-user": { window: 60, max: 3 },
        "/send-verification-email": { window: 60, max: 3 },
        "/sign-in/social": { window: 60, max: 10 },
        "/one-tap/callback": { window: 60, max: 10 },
      },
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
