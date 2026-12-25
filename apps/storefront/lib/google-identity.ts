import { loadPage } from "./load-page";

/**
 * Google Identity Services for the whole tab: one script and one
 * `initialize()`. Google keeps only the last configuration, so the card and
 * every button share it, and the sign-in on screen decides what happens next.
 */

type GoogleButtonConfig = Readonly<Record<string, string | number>>;

export type GoogleIdentity = Readonly<{
  initialize: (config: Readonly<Record<string, unknown>>) => void;
  prompt: () => void;
  cancel: () => void;
  renderButton: (container: HTMLElement, config: GoogleButtonConfig) => void;
}>;

export type GoogleSignInHandlers = Readonly<{
  /** Read when the customer picks an account, so they stay on the page they are on. */
  callbackURL: () => string;
  onRequest?: () => void;
  onLinkRequired: (href: string) => void;
  onFailure: (message: string) => void;
}>;

const scriptURL = "https://accounts.google.com/gsi/client";
let loading: Promise<GoogleIdentity> | null = null;
let current: GoogleSignInHandlers | null = null;

async function signIn(idToken: string): Promise<void> {
  const handlers = current;
  if (!handlers) return;
  const callbackURL = handlers.callbackURL();
  const { customerAuthClient, customerGoogleAuthFetchOptions } = await import("./customer-auth-client");
  const { error } = await customerAuthClient.$fetch("/one-tap/callback", {
    method: "POST",
    body: { idToken, callbackURL },
    ...customerGoogleAuthFetchOptions({
      isActive: () => current === handlers,
      callbackURL,
      onRequest: handlers.onRequest,
      onLinkRequired: handlers.onLinkRequired,
      onFailure: handlers.onFailure,
    }),
  });
  // The header reads the session once, so it needs a full load.
  if (!error) loadPage(callbackURL as `/${string}`);
}

function loadScript(): Promise<GoogleIdentity> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      script.remove();
      reject(new Error("Google sign-in could not be loaded"));
    };
    script.src = scriptURL;
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      const google = (window as unknown as { google?: { accounts?: { id?: GoogleIdentity } } }).google;
      if (google?.accounts?.id) resolve(google.accounts.id);
      else fail();
    };
    document.head.appendChild(script);
  });
}

/** Loads Google once and sends the next chosen account to these handlers. */
export async function openGoogleIdentity(
  clientId: string,
  handlers: GoogleSignInHandlers,
): Promise<GoogleIdentity> {
  current = handlers;
  loading ??= loadScript().then((google) => {
    google.initialize({
      client_id: clientId,
      callback: ({ credential }: Readonly<{ credential: string }>) => {
        signIn(credential).catch(() => {
          current?.onFailure("Google sign-in could not be completed. Check your connection and try again.");
        });
      },
      // The customer always clicks: nobody is signed in without choosing.
      auto_select: false,
      cancel_on_tap_outside: false,
      context: "signin",
      itp_support: true,
      ux_mode: "popup",
      // Used only where Google draws the card itself; Chrome places its own.
      prompt_parent_id: googleCardContainerId,
    });
    return google;
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Stops sending results to handlers whose screen has gone. */
export function closeGoogleIdentity(handlers: GoogleSignInHandlers): void {
  if (current === handlers) current = null;
}

/** The same id is on the empty element in `google-one-tap-prompt.tsx`. */
const googleCardContainerId = "google-card";

/**
 * Chrome draws the card itself and never says whether it is on screen, so
 * nothing of ours may follow it. Google draws its own card everywhere else.
 * Brave has the browser API but always refuses it.
 */
export function browserDrawsGoogleCard(browser: Readonly<{
  hasIdentityCredential: boolean;
  isBrave: boolean;
  userAgent: string;
}>): boolean {
  return browser.hasIdentityCredential
    && !browser.isBrave
    && !/Edg|OPR|SamsungBrowser/u.test(browser.userAgent);
}

function googleCardIsOnScreen(): boolean {
  const frame = document.querySelector<HTMLElement>("#credential_picker_container iframe, #credential_picker_iframe");
  return frame !== null && frame.getBoundingClientRect().height > 0;
}

const cardCheckEveryMs = 500;
const cardWaitMs = 5_000;

/**
 * Asks Google for its card. Calls `onUnavailable` once when Google has not
 * drawn one in time. No listener goes to `prompt()`: Google is retiring the
 * display moments and warns about any listener.
 */
export function showGoogleCard(google: GoogleIdentity, onUnavailable: () => void): () => void {
  google.prompt();
  if (browserDrawsGoogleCard({
    hasIdentityCredential: "IdentityCredential" in window,
    isBrave: "brave" in navigator,
    userAgent: navigator.userAgent,
  })) return () => google.cancel();

  let waited = 0;
  const timer = setInterval(() => {
    waited += cardCheckEveryMs;
    if (googleCardIsOnScreen()) {
      clearInterval(timer);
    } else if (waited >= cardWaitMs) {
      clearInterval(timer);
      google.cancel();
      onUnavailable();
    }
  }, cardCheckEveryMs);
  return () => {
    clearInterval(timer);
    google.cancel();
  };
}
