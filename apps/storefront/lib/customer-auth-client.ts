import { createAuthClient } from "better-auth/react";
import { emailOTPClient } from "better-auth/client/plugins";
import {
  currentCustomerSilentSignInBrowser,
  signOutCustomerWith,
} from "./customer-auth-sign-out";

export { customerGoogleAuthFetchOptions } from "./customer-auth-google-errors";

export const customerAuthClient = createAuthClient({
  basePath: "/api/customer-auth",
  plugins: [emailOTPClient()],
});

/** Signs the customer out and blocks silent Google re-sign-in. */
export function signOutCustomer(): Promise<{ error: unknown }> {
  return signOutCustomerWith(
    () => customerAuthClient.signOut(),
    currentCustomerSilentSignInBrowser(),
  );
}

/** Deletes the signed-in customer with their emailed token, then blocks silent Google re-sign-in. */
export function deleteCustomer(token: string): Promise<{ error: unknown }> {
  return signOutCustomerWith(
    () => customerAuthClient.deleteUser({ token }),
    currentCustomerSilentSignInBrowser(),
  );
}
