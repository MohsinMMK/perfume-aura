import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountPage } from "@/components/account-page";
import { AccountPasswordForm } from "@/components/account-password-form";
import { AccountProfileForm } from "@/components/account-profile-form";
import { AccountSettingsControls } from "@/components/account-settings-controls";
import {
  customerAuthProviderReadiness,
  isCustomerAuthEnabled,
} from "@/lib/customer-auth-policy";
import {
  resolveCustomerSettingsState,
  type CustomerSearchParamValue,
} from "@/lib/customer-auth-settings";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Account settings", robots: noIndexRobots };
export const dynamic = "force-dynamic";

export default async function AccountSettingsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ error?: CustomerSearchParamValue; linked?: CustomerSearchParamValue }>;
}>) {
  const enabled = isCustomerAuthEnabled();
  const params = await searchParams;
  const state = await resolveCustomerSettingsState({
    enabled,
    params,
    loadSession: async () => {
      // Better Auth loads only when accounts are on.
      const { createCustomerAuth } = await import("@/lib/customer-auth");
      return createCustomerAuth().api.getSession({ headers: await headers() });
    },
    listAccounts: async () => {
      const { createCustomerAuth } = await import("@/lib/customer-auth");
      return createCustomerAuth().api.listUserAccounts({ headers: await headers() });
    },
  });
  if (state.kind === "redirect") redirect(state.href);

  return (
    <AccountPage section="/account/settings" title="Settings" description="Your details, password and where you are signed in.">
      <div className="mt-8 grid max-w-xl gap-4">
        {enabled ? (
          <>
            <AccountProfileForm name={state.name} email={state.email} />
            <AccountPasswordForm email={state.email} hasPassword={state.hasPassword} />
          </>
        ) : null}
        <AccountSettingsControls
          enabled={enabled}
          googleAvailable={customerAuthProviderReadiness().google}
          googleConnected={state.googleConnected}
          hasPassword={state.hasPassword}
          linkError={state.linkError}
          linkedNotice={state.linkedNotice}
        />
      </div>
    </AccountPage>
  );
}
