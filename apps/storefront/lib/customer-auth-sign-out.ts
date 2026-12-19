export type CustomerSilentSignInBrowser = Readonly<{
  google?: { accounts?: { id?: { disableAutoSelect?: () => void } } };
  credentials?: { preventSilentAccess?: () => Promise<void> };
}>;

/** The running browser's Google Identity Services and credential store. */
export function currentCustomerSilentSignInBrowser(): CustomerSilentSignInBrowser | null {
  if (typeof window === "undefined") return null;
  return {
    google: (window as unknown as CustomerSilentSignInBrowser).google,
    credentials: typeof navigator === "undefined" ? undefined : navigator.credentials,
  };
}

/**
 * Stops the browser and Google Identity Services from silently signing the
 * customer back in after sign-out (the FedCM step `oneTapClient` performs,
 * which the shared client without a Google client ID cannot run).
 */
export async function preventCustomerSilentSignIn(
  browser: CustomerSilentSignInBrowser | null,
): Promise<void> {
  if (!browser) return;
  browser.google?.accounts?.id?.disableAutoSelect?.();
  if (typeof browser.credentials?.preventSilentAccess === "function") {
    await browser.credentials.preventSilentAccess();
  }
}

/**
 * Signs the customer out, then blocks silent Google re-sign-in. A failed
 * sign-out leaves the browser state alone and reports the error.
 */
export async function signOutCustomerWith(
  signOut: () => Promise<Readonly<{ error?: unknown }>>,
  browser: CustomerSilentSignInBrowser | null,
): Promise<{ error: unknown }> {
  const result = await signOut();
  if (result.error) return { error: result.error };
  try {
    await preventCustomerSilentSignIn(browser);
  } catch {
    // The session cookie is already gone; a browser without FedCM support
    // has no silent credential state to clear.
  }
  return { error: null };
}
