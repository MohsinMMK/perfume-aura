import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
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
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Customer account</p>
      <h1 className="mt-3 font-display text-6xl sm:text-8xl">Settings</h1>
      <AccountSettingsControls
        enabled={enabled}
        googleAvailable={customerAuthProviderReadiness().google}
        googleConnected={state.googleConnected}
        linkError={state.linkError}
        linkedNotice={state.linkedNotice}
      />
    </>
  );
}
