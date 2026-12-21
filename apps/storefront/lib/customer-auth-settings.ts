import { customerSignInHref } from "./customer-auth-policy";
import {
  customerGoogleLinkErrorMessage,
  customerSettingsPath,
} from "./customer-auth-link-policy";

export type CustomerSearchParamValue = string | string[] | undefined;

/**
 * Next.js passes a repeated query parameter as an array. Auth pages only act
 * on a single value, so a repeated parameter is ignored rather than guessed.
 */
export function singleSearchParam(value: CustomerSearchParamValue): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export type CustomerSettingsState =
  | Readonly<{ kind: "redirect"; href: string }>
  | Readonly<{
      kind: "render";
      email: string;
      name: string;
      /** False for a customer who only ever used Google. */
      hasPassword: boolean;
      googleConnected: boolean;
      linkError: string | null;
      linkedNotice: string | null;
    }>;

/**
 * Decides what Settings shows. While accounts are off nothing is loaded. When
 * they are on, a visitor without a session is sent to sign in and returned to
 * Settings, before any account data is read.
 */
export async function resolveCustomerSettingsState(
  input: Readonly<{
    enabled: boolean;
    params: Readonly<{ error?: CustomerSearchParamValue; linked?: CustomerSearchParamValue }>;
    loadSession: () => Promise<Readonly<{ user?: Readonly<{ email: string; name: string }> | null }> | null>;
    listAccounts: () => Promise<readonly Readonly<{ providerId: string }>[]>;
  }>,
): Promise<CustomerSettingsState> {
  if (!input.enabled) {
    return {
      kind: "render", email: "", name: "", hasPassword: false,
      googleConnected: false, linkError: null, linkedNotice: null,
    };
  }
  const session = await input.loadSession();
  if (!session?.user) {
    return { kind: "redirect", href: customerSignInHref(customerSettingsPath) };
  }
  const accounts = await input.listAccounts();
  const googleConnected = accounts.some((account) => account.providerId === "google");
  const linkError = customerGoogleLinkErrorMessage(singleSearchParam(input.params.error));
  const linkedNotice =
    !linkError && singleSearchParam(input.params.linked) === "google" && googleConnected
      ? "Google sign-in connected. You can now continue with Google."
      : null;
  return {
    kind: "render",
    email: session.user.email,
    name: session.user.name,
    hasPassword: accounts.some((account) => account.providerId === "credential"),
    googleConnected,
    linkError,
    linkedNotice,
  };
}
