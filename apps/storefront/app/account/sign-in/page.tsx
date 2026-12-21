import type { Metadata } from "next";
import Link from "next/link";
import { AccountAuthShell } from "@/components/account-auth-shell";
import { AccountForm } from "@/components/account-form";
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
    ? "This email already has a Perfume Aura account with a password. Sign in with that password to continue. Not verified yet? Use the link in your verification email, or reset your password. Once signed in, choose Connect Google in Settings to use Google next time."
    : singleSearchParam(params.password) === "changed"
    ? "Your new password is saved. Sign in with it to continue."
    : verification === "done"
    ? singleSearchParam(params.error)
      ? "That verification link has expired or is no longer valid. Sign in with your email and password, and we will send a new one if you still need it."
      : "Your email is verified. Sign in to continue."
    : verification === "required"
    ? "Verify your email before continuing. We will return you to the page you requested after sign-in."
    : checkoutIntent
      ? "Sign in to continue checkout. Your cart is saved."
      : undefined;

  return (
    <AccountAuthShell
      title="Sign in to Perfume Aura"
      description="Use Google for the quickest return, or continue with the email and password connected to your customer account."
      supportingText="One customer account keeps checkout, delivery details, and order history connected."
      // /account/register is a 404 while customer accounts are off.
      footer={enabled ? <p>New to Perfume Aura? <Link href={registerHref} className="font-semibold text-[var(--aura-ink)] underline underline-offset-4">Create an account</Link>.</p> : null}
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
