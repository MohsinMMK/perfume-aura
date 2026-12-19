import { googleOneTapCallbackURL } from "./google-one-tap-policy";

/**
 * Error code the server's `user.validateUserInfo` gate returns when Google
 * has not verified the email on the identity being signed in, created or
 * linked. Kept here so the server gate and the browser copy agree.
 */
export const customerGoogleEmailNotVerifiedCode = "google_email_not_verified";

export type CustomerGoogleAuthFailure =
  | "account-not-linked"
  | "email-not-verified"
  | "rate-limited"
  | "unavailable";

type CustomerGoogleAuthErrorShape = Readonly<{
  status?: number;
  code?: string;
  message?: string;
}>;

/**
 * Better Auth reports an existing email/password customer who taps Google
 * (implicit linking is disabled) as a 401 whose body carries only the message
 * "account not linked". An unverified email arrives as a 403 carrying either
 * Better Auth's EMAIL_NOT_VERIFIED code or the storefront's Google gate code.
 * Other 403s (for example a CSRF or origin refusal) are not email problems.
 */
export function classifyCustomerGoogleAuthError(
  error: CustomerGoogleAuthErrorShape | null | undefined,
): CustomerGoogleAuthFailure {
  const code = error?.code?.toUpperCase();
  const message = error?.message?.trim().toLowerCase();
  if (code === "ACCOUNT_NOT_LINKED" || message === "account not linked") {
    return "account-not-linked";
  }
  if (
    code === "EMAIL_NOT_VERIFIED" ||
    code === customerGoogleEmailNotVerifiedCode.toUpperCase()
  ) {
    return "email-not-verified";
  }
  if (error?.status === 429) return "rate-limited";
  return "unavailable";
}

/**
 * Where to send a customer whose email already has a password account: sign
 * in with the password (or finish verifying it), keeping the page they asked
 * for. Connecting Google is offered from Settings, not forced here.
 */
export const customerGoogleLinkRequiredNotice = "link-required";
export function customerGoogleLinkRequiredHref(callbackURL: string): string {
  const query = new URLSearchParams({ google: customerGoogleLinkRequiredNotice });
  const normalized = googleOneTapCallbackURL(callbackURL, "");
  if (normalized !== "/account") query.set("callbackURL", normalized);
  return `/account/sign-in?${query.toString()}`;
}

export function customerGoogleAuthFailureMessage(
  failure: Exclude<CustomerGoogleAuthFailure, "account-not-linked">,
): string {
  switch (failure) {
    case "email-not-verified":
      return "Google has not verified this email address, so it cannot be used to sign in. Verify it with Google, or continue with email and password.";
    case "rate-limited":
      return "Too many sign-in attempts. Wait a minute, then try again.";
    case "unavailable":
      return "Google sign-in could not be completed. Please try again, or continue with email and password.";
  }
}

/**
 * `fetchOptions` for every Google button and One Tap prompt, so a rejected
 * Google sign-in is never silent. Loaded with the auth client, not the shell.
 */
export function customerGoogleAuthFetchOptions(
  handlers: Readonly<{
    isActive: () => boolean;
    callbackURL: string;
    onLinkRequired: (href: string) => void;
    onFailure: (message: string) => void;
    onRequest?: () => void;
  }>,
) {
  return {
    onRequest: () => {
      if (handlers.isActive()) handlers.onRequest?.();
    },
    onError: ({ error }: { error: CustomerGoogleAuthErrorShape }) => {
      if (!handlers.isActive()) return;
      const failure = classifyCustomerGoogleAuthError(error);
      if (failure === "account-not-linked") {
        handlers.onLinkRequired(customerGoogleLinkRequiredHref(handlers.callbackURL));
        return;
      }
      handlers.onFailure(customerGoogleAuthFailureMessage(failure));
    },
  };
}
