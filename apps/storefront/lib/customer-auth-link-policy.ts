export const customerSettingsPath = "/account/settings";
export const customerGoogleLinkedCallbackURL = `${customerSettingsPath}?linked=google`;
export const customerGoogleLinkErrorCallbackURL = customerSettingsPath;

const customerGoogleLinkErrorMessages: Readonly<Record<string, string>> = {
  email_does_not_match:
    "That Google account uses a different email address. Choose the Google account with the same email as your Perfume Aura account.",
  account_already_linked_to_different_user:
    "That Google account is already connected to another Perfume Aura account.",
  unable_to_link_account:
    "Google could not be connected. Make sure the Google email address is verified, then try again.",
  access_denied: "Google connection was cancelled. Nothing was changed.",
};

/** Maps Better Auth's `?error=` code on Settings to fixed customer copy. */
export function customerGoogleLinkErrorMessage(
  code: string | undefined,
): string | null {
  if (!code) return null;
  return Object.hasOwn(customerGoogleLinkErrorMessages, code)
    ? (customerGoogleLinkErrorMessages[code] as string)
    : "Google could not be connected. Please try again.";
}
