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
 * "account not linked". An unverified Google email arrives as a 403 with the
 * EMAIL_NOT_VERIFIED code.
 */
export function classifyCustomerGoogleAuthError(
  error: CustomerGoogleAuthErrorShape | null | undefined,
): CustomerGoogleAuthFailure {
  const code = error?.code?.toUpperCase();
  const message = error?.message?.trim().toLowerCase();
  if (code === "ACCOUNT_NOT_LINKED" || message === "account not linked") {
    return "account-not-linked";
  }
  if (error?.status === 403 || code === "EMAIL_NOT_VERIFIED") {
    return "email-not-verified";
  }
  if (error?.status === 429) return "rate-limited";
  return "unavailable";
}

/**
 * Where to send a customer whose email already has a password: sign in with
 * the password, then land on Settings to connect Google explicitly.
 */
export const customerGoogleLinkRequiredNotice = "link-required";
export const customerGoogleLinkRequiredHref =
  `/account/sign-in?google=${customerGoogleLinkRequiredNotice}&callbackURL=%2Faccount%2Fsettings`;

export function customerGoogleAuthFailureMessage(
  failure: Exclude<CustomerGoogleAuthFailure, "account-not-linked">,
): string {
  switch (failure) {
    case "email-not-verified":
      return "We could not confirm this Google email address. Check your inbox for a verification link, or continue with email and password.";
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
        handlers.onLinkRequired(customerGoogleLinkRequiredHref);
        return;
      }
      handlers.onFailure(customerGoogleAuthFailureMessage(failure));
    },
  };
}
