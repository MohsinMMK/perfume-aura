import { createAuthClient } from "better-auth/react";
import { oneTapClient } from "better-auth/client/plugins";

export { customerGoogleAuthFetchOptions } from "./customer-auth-google-errors";

export const customerAuthClient = createAuthClient({
  basePath: "/api/customer-auth",
});

export function createCustomerGoogleAuthClient(clientId: string) {
  const normalizedClientId = clientId.trim();
  if (!normalizedClientId) {
    throw new Error("A Google client ID is required for Google sign-in");
  }

  return createAuthClient({
    basePath: "/api/customer-auth",
    plugins: [
      oneTapClient({
        clientId: normalizedClientId,
        autoSelect: false,
        cancelOnTapOutside: true,
        context: "signin",
        promptOptions: {
          fedCM: true,
          maxAttempts: 1,
        },
      }),
    ],
  });
}

/**
 * Stops the browser and Google Identity Services from silently signing the
 * customer back in after sign-out (the FedCM step `oneTapClient` performs,
 * which the shared client without a Google client ID cannot run).
 */
export async function preventCustomerSilentSignIn(): Promise<void> {
  if (typeof window === "undefined") return;
  const googleIdentity = (
    window as unknown as {
      google?: { accounts?: { id?: { disableAutoSelect?: () => void } } };
    }
  ).google?.accounts?.id;
  googleIdentity?.disableAutoSelect?.();
  if (typeof navigator.credentials?.preventSilentAccess === "function") {
    await navigator.credentials.preventSilentAccess();
  }
}

/** Signs the customer out and blocks silent Google re-sign-in. */
export async function signOutCustomer(): Promise<{ error: unknown }> {
  const result = await customerAuthClient.signOut();
  if (result.error) return { error: result.error };
  try {
    await preventCustomerSilentSignIn();
  } catch {
    // The session cookie is already gone; a browser without FedCM support
    // has no silent credential state to clear.
  }
  return { error: null };
}
