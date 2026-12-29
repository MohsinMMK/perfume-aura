type AuthClientError = {
  code?: string;
  message?: string;
  status?: number;
  statusText?: string;
};

const UNAVAILABLE_CODES = new Set([
  "INTERNAL_SERVER_ERROR",
  "SERVICE_UNAVAILABLE",
  "TIMEOUT",
  "UNKNOWN",
]);

const UNAVAILABLE_MESSAGE =
  "Sign-in service is temporarily unavailable. Try again.";

const RESET_UNAVAILABLE_MESSAGE =
  "We could not save the new password. Check your internet and try again.";
const RESET_LINK_UNAVAILABLE_MESSAGE =
  "We could not ask for a link. Check your internet and try again.";
const TOO_MANY_TRIES_MESSAGE = "Too many tries. Wait a minute, then try again.";

function isUnavailable(error: AuthClientError | null | undefined): boolean {
  return (
    (typeof error?.status === "number" && error.status >= 500) ||
    (error?.code !== undefined && UNAVAILABLE_CODES.has(error.code.toUpperCase())) ||
    /(?:fetch failed|network|service unavailable|timeout|timed out)/i.test(
      `${error?.statusText ?? ""} ${error?.message ?? ""}`,
    )
  );
}

/**
 * Keep credential failures generic while distinguishing an unavailable auth
 * service from a bad password. This prevents database/server outages from
 * being presented to the owner as a credential problem.
 */
export function signInErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) return TOO_MANY_TRIES_MESSAGE;
  if (isUnavailable(error)) return UNAVAILABLE_MESSAGE;

  return "Invalid email or password";
}

export function signInNetworkErrorMessage(): string {
  return UNAVAILABLE_MESSAGE;
}

/** What went wrong with a sign-in code, without the auth library's own words. */
export function twoFactorErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  switch (error?.code) {
    case "INVALID_BACKUP_CODE":
      return "That recovery code did not work. Each one works only once.";
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "Too many wrong codes. Wait 15 minutes, then try again.";
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return "Too many wrong codes. Go back and sign in again.";
    case "INVALID_TWO_FACTOR_COOKIE":
      return "This sign-in took too long. Go back and sign in again.";
  }
  if (error?.status === 429) return TOO_MANY_TRIES_MESSAGE;
  if (isUnavailable(error)) return UNAVAILABLE_MESSAGE;
  return "That code did not work. Try the newest one.";
}

/** Never says whether the address was the right one: the server does not either. */
export function ownerSetupErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.code === "OWNER_SETUP_CODE_EXPIRED") {
    return "That code no longer works. Send a new one.";
  }
  if (error?.code === "OWNER_SETUP_INVALID_CODE") {
    return "That code did not work. Try the newest one.";
  }
  if (error?.status === 429) return "Too many tries. Wait a few minutes, then try again.";
  if (isUnavailable(error)) return "We could not do that. Check your internet and try again.";
  return "That did not work. Check your details and try again.";
}

export const INVALID_RESET_LINK_MESSAGE =
  "This link is invalid or has expired. Ask for a new one.";

/** Blames the link only when the link is the problem. */
export function resetPasswordErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) return TOO_MANY_TRIES_MESSAGE;
  if (isUnavailable(error)) return RESET_UNAVAILABLE_MESSAGE;
  return INVALID_RESET_LINK_MESSAGE;
}

export function resetPasswordNetworkErrorMessage(): string {
  return RESET_UNAVAILABLE_MESSAGE;
}

/**
 * Why no link was asked for. The server answers the same for every address, so
 * a refusal here never says whether an account exists.
 */
export function requestResetErrorMessage(
  error: AuthClientError | null | undefined,
): string {
  if (error?.status === 429) return TOO_MANY_TRIES_MESSAGE;
  return RESET_LINK_UNAVAILABLE_MESSAGE;
}
