import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, formCsrfMiddleware } from "better-auth/api";
import { z } from "zod";
import { AUTH_PASSWORD_MAX_LENGTH, AUTH_PASSWORD_MIN_LENGTH } from "./auth-policy";
import { completeOwnerSetup, issueOwnerSetupCode } from "./owner-setup";
import {
  OWNER_SETUP_CODE_LENGTH,
  OWNER_SETUP_COMPLETE_PATH,
  OWNER_SETUP_REQUEST_PATH,
  ownerSetupEmail,
} from "./owner-setup-policy";

const email = z.string().trim().toLowerCase().max(320);
const requestBody = z.object({ email });
const completeBody = z.object({
  email,
  code: z.string().regex(new RegExp(`^\\d{${OWNER_SETUP_CODE_LENGTH}}$`)),
  password: z.string().min(AUTH_PASSWORD_MIN_LENGTH).max(AUTH_PASSWORD_MAX_LENGTH),
});

/**
 * Both endpoints refuse other websites, as Better Auth's own sign-in does, and
 * have their own database rate limits in `auth.ts`.
 */
export function ownerSetup(options: {
  deliverCode: (mail: { to: string; code: string }) => Promise<void>;
}) {
  return {
    id: "owner-setup",
    endpoints: {
      requestOwnerSetupCode: createAuthEndpoint(
        OWNER_SETUP_REQUEST_PATH,
        { method: "POST", body: requestBody, use: [formCsrfMiddleware] },
        async (context) => {
          const allowed = ownerSetupEmail();
          if (!allowed) throw new APIError("NOT_FOUND");
          // The answer is the same for every address, so it never tells which one is right.
          if (context.body.email === allowed) {
            const code = await issueOwnerSetupCode(allowed, context.context.secret);
            if (code) {
              await context.context.runInBackgroundOrAwait(
                options.deliverCode({ to: allowed, code }),
              );
            }
          }
          return context.json({ success: true });
        },
      ),
      completeOwnerSetup: createAuthEndpoint(
        OWNER_SETUP_COMPLETE_PATH,
        { method: "POST", body: completeBody, use: [formCsrfMiddleware] },
        async (context) => {
          const allowed = ownerSetupEmail();
          if (!allowed) throw new APIError("NOT_FOUND");
          const { code, password } = context.body;
          const result =
            context.body.email === allowed
              ? await completeOwnerSetup({ email: allowed, code, password, secret: context.context.secret })
              : "invalid-code";
          if (result === "completed") return context.json({ success: true });
          if (result === "code-expired") {
            throw new APIError("BAD_REQUEST", { code: "OWNER_SETUP_CODE_EXPIRED", message: "Code expired" });
          }
          // A finished setup answers like a wrong code.
          throw new APIError("BAD_REQUEST", { code: "OWNER_SETUP_INVALID_CODE", message: "Invalid code" });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
