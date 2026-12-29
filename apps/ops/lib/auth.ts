import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { adminAc, userAc } from "better-auth/plugins/admin/access";
import { twoFactor } from "better-auth/plugins/two-factor";
import {
  account,
  db,
  rateLimit,
  session,
  twoFactor as twoFactorTable,
  user,
  verification,
} from "@perfume-aura/db";
import {
  AUTH_PASSWORD_MAX_LENGTH,
  AUTH_PASSWORD_MIN_LENGTH,
  DEFAULT_USER_ROLE,
  OWNER_ROLE,
  STAFF_ROLE,
  RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS,
  resolveAuthBaseUrl,
  resolveAuthTrustedOrigins,
} from "./auth-policy";
import { resolveAuthSecret } from "./auth-secret";
import { sendOwnerSetupCode, sendPasswordResetEmail } from "./mail";
import { reportOpsHandledError } from "./observability-log";
import { isOpsTwoFactorRequired } from "./ops-security-policy";
import { ownerSetup } from "./owner-setup-plugin";
import { OWNER_SETUP_COMPLETE_PATH, OWNER_SETUP_REQUEST_PATH } from "./owner-setup-policy";
import { markStaffInvitationAccepted } from "./staff-invitation-events";
import { trackResetDelivery } from "./staff-invite-delivery";

const baseURL = resolveAuthBaseUrl();
const trustedOrigins = resolveAuthTrustedOrigins();

type AuthDependencies = {
  deliverPasswordResetEmail: typeof sendPasswordResetEmail;
  deliverOwnerSetupCode?: (mail: { to: string; code: string }) => Promise<void>;
  markStaffInvitationAccepted?: typeof markStaffInvitationAccepted;
};

const defaultAuthDependencies: AuthDependencies = {
  deliverPasswordResetEmail: sendPasswordResetEmail,
};

/**
 * Better Auth server. Public sign-up stays off: `ownerSetup` opens the one owner
 * account, only for the address in OPS_OWNER_SETUP_EMAIL.
 * Aligns with better-auth-best-practices + better-auth-security-best-practices.
 * Prefer BETTER_AUTH_URL / BETTER_AUTH_SECRET env (see .env.example).
 */
export function createAuth(
  dependencies: AuthDependencies = defaultAuthDependencies,
) {
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user,
        session,
        account,
        verification,
        rateLimit,
        twoFactor: twoFactorTable,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: AUTH_PASSWORD_MIN_LENGTH,
      maxPasswordLength: AUTH_PASSWORD_MAX_LENGTH,
      resetPasswordTokenExpiresIn:
        RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: resetUser, url }) => {
        await trackResetDelivery((isInvite) =>
          dependencies.deliverPasswordResetEmail({
            to: resetUser.email,
            resetUrl: url,
            isInvite,
          }),
        );
      },
      onPasswordReset: async ({ user: resetUser }) => {
        // The new password is already saved: a failed invitation record must not
        // tell the person that it was not. The next reset records it.
        try {
          await (dependencies.markStaffInvitationAccepted ?? markStaffInvitationAccepted)(
            resetUser.id,
          );
        } catch (error) {
          reportOpsHandledError(error, "auth.invitation_accepted");
        }
      },
    },
    secret: resolveAuthSecret(),
    baseURL,
    trustedOrigins: [...trustedOrigins],
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "rateLimit",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 1 },
        "/request-password-reset": { window: 60, max: 3 },
        [OWNER_SETUP_REQUEST_PATH]: { window: 60 * 10, max: 6 },
        [OWNER_SETUP_COMPLETE_PATH]: { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    /**
     * Operations never exposes Better Auth's admin endpoints directly: every one
     * of them is listed here, reads included. Server-side invite/deactivation
     * workflows use auth.api and append their own immutable audit events. Enforced 2FA also removes the public disable
     * endpoint, so a protected user cannot bypass it with a raw request.
     */
    disabledPaths: [
      "/admin/ban-user",
      "/admin/create-user",
      "/admin/get-user",
      "/admin/has-permission",
      "/admin/impersonate-user",
      "/admin/list-user-sessions",
      "/admin/list-users",
      "/admin/remove-user",
      "/admin/revoke-user-session",
      "/admin/revoke-user-sessions",
      "/admin/set-role",
      "/admin/set-user-password",
      "/admin/stop-impersonating",
      "/admin/unban-user",
      "/admin/update-user",
      ...(isOpsTwoFactorRequired() ? ["/two-factor/disable"] : []),
    ],
    advanced: {
      useSecureCookies: process.env.NODE_ENV === "production",
      disableCSRFCheck: false,
      disableOriginCheck: false,
      crossSubDomainCookies: {
        enabled: false,
      },
      backgroundTasks: {
        /**
         * Hostinger runs a long-lived Node process, so SMTP work can complete on
         * the active event loop without delaying the enumeration-safe response.
         */
        handler: (task) => {
          void task.catch(() => {
            // The mail boundary already converts failures to a redacted error.
          });
        },
      },
    },
    plugins: [
      admin({
        adminRoles: [OWNER_ROLE],
        defaultRole: DEFAULT_USER_ROLE,
        roles: {
          [OWNER_ROLE]: adminAc,
          [STAFF_ROLE]: userAc,
          [DEFAULT_USER_ROLE]: userAc,
        },
      }),
      twoFactor({
        issuer: "Perfume Aura Ops",
        trustDeviceMaxAge: 60 * 60 * 24 * 30,
      }),
      ownerSetup({
        deliverCode: async (mail) => {
          try {
            await (dependencies.deliverOwnerSetupCode ?? sendOwnerSetupCode)(mail);
          } catch (error) {
            // The page's answer never depends on the address, so only we hear of it.
            reportOpsHandledError(error, "auth.owner_setup_code");
          }
        },
      }),
      nextCookies(),
    ],
  });
}

export const auth = createAuth();
