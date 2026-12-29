/** One set of numbers for the auth server, the email and the page. */
export const OWNER_SETUP_CODE_LENGTH = 6;
export const OWNER_SETUP_CODE_MINUTES = 10;
/** Wrong tries before a code stops working. */
export const OWNER_SETUP_CODE_TRIES = 3;
/** A new code is not sent more often than this, nor more than this a day. */
export const OWNER_SETUP_RESEND_SECONDS = 60;
export const OWNER_SETUP_CODES_PER_DAY = 20;

export const OWNER_SETUP_REQUEST_PATH = "/owner-setup/request-code";
export const OWNER_SETUP_COMPLETE_PATH = "/owner-setup/complete";

type OwnerSetupEnvironment = Readonly<{ OPS_OWNER_SETUP_EMAIL?: string }>;

/**
 * The only address that may open the owner account, or null while owner setup is
 * closed. Whoever can read this mailbox becomes the owner, so the value belongs
 * to the server's own settings and is removed again afterwards.
 */
export function ownerSetupEmail(
  environment: OwnerSetupEnvironment = {
    OPS_OWNER_SETUP_EMAIL: process.env.OPS_OWNER_SETUP_EMAIL,
  },
): string | null {
  const email = environment.OPS_OWNER_SETUP_EMAIL?.trim().toLowerCase();
  return email && email.length <= 320 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)
    ? email
    : null;
}
