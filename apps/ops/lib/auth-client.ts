import { createAuthClient } from "better-auth/react";
import {
  adminClient,
  inferAdditionalFields,
  twoFactorClient,
} from "better-auth/client/plugins";
import type { auth } from "./auth";

/**
 * Browser / client-side Better Auth client.
 * Same-origin inference avoids baking a deployment origin into the ZIP.
 */
export const authClient = createAuthClient({
  plugins: [
    adminClient(),
    // The sign-in form opens the code page itself, so it can keep where to go next.
    twoFactorClient(),
    inferAdditionalFields<typeof auth>(),
  ],
});

export const { signOut } = authClient;
