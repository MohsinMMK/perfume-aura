import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountAuthShell } from "@/components/account-auth-shell";
import { AccountForm } from "@/components/account-form";
import { textLinkClass } from "@/components/link-styles";
import {
  customerAuthProviderReadiness,
  normalizeCustomerCallbackURL,
  resolveCustomerGoogleClientId,
  isCustomerAuthEnabled,
} from "@/lib/customer-auth-policy";
import { singleSearchParam, type CustomerSearchParamValue } from "@/lib/customer-auth-settings";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Create account", robots: noIndexRobots };

export default async function RegisterPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ callbackURL?: CustomerSearchParamValue }> }>) {
  const enabled = isCustomerAuthEnabled();
  if (!enabled) notFound();

  const callbackURL = normalizeCustomerCallbackURL(singleSearchParam((await searchParams).callbackURL));
  const signInHref = callbackURL === "/account"
    ? "/account/sign-in"
    : `/account/sign-in?callbackURL=${encodeURIComponent(callbackURL)}`;

  return (
    <AccountAuthShell
      title="Create your account"
      description="Use Google or a code sent to your email."
      footer={<p>Already have an account? <Link href={signInHref} className={textLinkClass}>Sign in</Link>.</p>}
    >
      <AccountForm
        mode="register"
        enabled={enabled}
        providers={customerAuthProviderReadiness()}
        googleClientId={resolveCustomerGoogleClientId()}
        callbackURL={callbackURL}
      />
    </AccountAuthShell>
  );
}
