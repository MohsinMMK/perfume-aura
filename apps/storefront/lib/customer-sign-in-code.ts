/** One set of numbers for the auth server, the email and the page. */
export const customerSignInCodeLength = 6;
export const customerSignInCodeMinutes = 10;

/**
 * Better Auth endpoints the email-code plugin adds and the storefront does not
 * use. Each would be another way to test a code or change an account.
 */
export const closedCustomerCodePaths: readonly string[] = [
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/email-otp/reset-password",
  "/forget-password/email-otp",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

/**
 * Better Auth endpoints that open an account with a password or prove an email
 * by link. A code does both, and it removes a password set before the email was
 * proven; a password is added later from Settings.
 */
export const closedCustomerPasswordPaths: readonly string[] = [
  "/sign-up/email",
  "/verify-email",
  "/send-verification-email",
];

/** Today's account emails are used up; see `customer-email-allowance.ts`. */
export const customerEmailLimitCode = "ACCOUNT_EMAIL_LIMIT";

export function customerSignInCodeFailureMessage(
  step: "send" | "check",
  error: Readonly<{ status: number; code?: string }>,
): string {
  if (step === "send") {
    if (error.code === customerEmailLimitCode) return "We cannot send more codes today. Continue with Google, or try again tomorrow.";
    if (error.status === 429) return "Too many codes asked for. Wait 10 minutes, then try again.";
    if (error.code === "INVALID_EMAIL") return "Check your email address and try again.";
    return "The code could not be sent. Please try again.";
  }
  if (error.status === 429) return "Too many attempts. Wait a minute, then try again.";
  switch (error.code) {
    case "INVALID_OTP":
      return "That code is not right. Use the code in the newest email.";
    case "OTP_EXPIRED":
    case "TOO_MANY_ATTEMPTS":
      return "That code no longer works. Send a new one.";
    default:
      return "Sign-in could not be completed. Please try again.";
  }
}
