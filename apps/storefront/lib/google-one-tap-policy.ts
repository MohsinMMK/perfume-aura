/** Accounts have their own Google button, and nothing may cover a payment or a private order. */
const pagesWithoutGoogleCard = /^\/(?:account|checkout|order)(?:\/|$)/u;

/** Every public page offers Google's account card to a signed-out visitor. */
export function shouldOfferGoogleOneTap(pathname: string): boolean {
  return !pagesWithoutGoogleCard.test(pathname);
}

export function googleOneTapCallbackURL(
  pathname: string,
  search: string,
): string {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname.includes("\\")) {
    return "/account";
  }
  const normalizedSearch = search && !search.startsWith("?") ? `?${search}` : search;
  try {
    const base = new URL("https://perfumeaura.com");
    const resolved = new URL(`${pathname}${normalizedSearch}`, base);
    return resolved.origin === base.origin
      ? `${resolved.pathname}${resolved.search}`
      : "/account";
  } catch {
    return "/account";
  }
}

const signInEntryPaths = new Set([
  "/",
  "/account",
  "/account/sign-in",
  "/account/register",
  "/account/recover",
]);

/** Header sign-in link that returns the customer to the page they were on. */
export function customerSignInHrefFromPath(pathname: string): string {
  if (signInEntryPaths.has(pathname)) return "/account/sign-in";
  const callbackURL = googleOneTapCallbackURL(pathname, "");
  return callbackURL === "/account"
    ? "/account/sign-in"
    : `/account/sign-in?callbackURL=${encodeURIComponent(callbackURL)}`;
}
