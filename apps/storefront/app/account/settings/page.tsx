import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountSettingsControls } from "@/components/account-settings-controls";
import {
  customerAuthProviderReadiness,
  customerSignInHref,
  isCustomerAuthEnabled,
} from "@/lib/customer-auth-policy";
import {
  customerGoogleLinkErrorMessage,
  customerSettingsPath,
} from "@/lib/customer-auth-link-policy";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Account settings", robots: noIndexRobots };
export const dynamic = "force-dynamic";

export default async function AccountSettingsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ error?: string; linked?: string }>;
}>) {
  const enabled = isCustomerAuthEnabled();
  const params = await searchParams;
  let googleConnected = false;

  if (enabled) {
    const { createCustomerAuth } = await import("@/lib/customer-auth");
    const auth = createCustomerAuth();
    const requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session?.user) redirect(customerSignInHref(customerSettingsPath));
    const accounts = await auth.api.listUserAccounts({ headers: requestHeaders });
    googleConnected = accounts.some((account) => account.providerId === "google");
  }

  const linkError = enabled ? customerGoogleLinkErrorMessage(params.error) : null;
  const linkedNotice =
    enabled && !linkError && params.linked === "google" && googleConnected
      ? "Google sign-in connected. You can now continue with Google."
      : null;

  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Customer account</p>
      <h1 className="mt-3 font-display text-6xl sm:text-8xl">Settings</h1>
      <AccountSettingsControls
        enabled={enabled}
        googleAvailable={customerAuthProviderReadiness().google}
        googleConnected={googleConnected}
        linkError={linkError}
        linkedNotice={linkedNotice}
      />
    </>
  );
}
