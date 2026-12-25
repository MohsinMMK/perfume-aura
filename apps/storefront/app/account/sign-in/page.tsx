import type { Metadata } from "next";
import Link from "next/link";
import { AccountAuthShell } from "@/components/account-auth-shell";
import { AccountForm } from "@/components/account-form";
import { textLinkClass } from "@/components/link-styles";
import {
  customerAuthProviderReadiness,
  normalizeCustomerCallbackURL,
  resolveCustomerGoogleClientId,
  isCustomerAuthEnabled,
} from "@/lib/customer-auth-policy";
import { customerGoogleLinkRequiredNotice } from "@/lib/customer-auth-google-errors";
import {
  singleSearchParam,
  type CustomerSearchParamValue,
} from "@/lib/customer-auth-settings";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Sign in", robots: noIndexRobots };

export default async function SignInPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{
    callbackURL?: CustomerSearchParamValue;
    google?: CustomerSearchParamValue;
    verification?: CustomerSearchParamValue;
    password?: CustomerSearchParamValue;
    error?: CustomerSearchParamValue;
  }>;
}>) {
  const enabled = isCustomerAuthEnabled();
  const params = await searchParams;
  const callbackURL = normalizeCustomerCallbackURL(singleSearchParam(params.callbackURL));
  const registerHref = callbackURL === "/account"
    ? "/account/register"
    : `/account/register?callbackURL=${encodeURIComponent(callbackURL)}`;
  const checkoutIntent = callbackURL === "/checkout";
  const verification = singleSearchParam(params.verification);
  const notice = singleSearchParam(params.google) === customerGoogleLinkRequiredNotice
    ? "This email already has an account. Sign in with an email code or your password. Then choose Connect Google in Settings."
    : singleSearchParam(params.password) === "changed"
    ? "New password saved. Sign in with it."
    : verification === "done"
    ? singleSearchParam(params.error)
      ? "That link no longer works. Sign in with an email code instead."
      : "Email verified. Sign in to continue."
    : verification === "required"
    ? "Sign in with an email code to verify your email."
    : checkoutIntent
      ? "Sign in to continue checkout. Your cart is saved."
      : undefined;

  return (
    <AccountAuthShell
      title="Sign in to Perfume Aura"
      description="Use Google or a code sent to your email."
      // /account/register is a 404 while customer accounts are off.
      footer={enabled ? <p>New to Perfume Aura? <Link href={registerHref} className={textLinkClass}>Create an account</Link>.</p> : null}
    >
      <AccountForm
        mode="sign-in"
        enabled={enabled}
        providers={customerAuthProviderReadiness()}
        googleClientId={resolveCustomerGoogleClientId()}
        callbackURL={callbackURL}
        notice={notice}
      />
    </AccountAuthShell>
  );
}
