import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountAuthShell } from "@/components/account-auth-shell";
import { AccountForm } from "@/components/account-form";
import { textLinkClass } from "@/components/link-styles";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { customerAuthProviderReadiness, isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { singleSearchParam, type CustomerSearchParamValue } from "@/lib/customer-auth-settings";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Account recovery",
  robots: noIndexRobots,
  // The emailed link lands here with a one-time token in its address.
  referrer: "no-referrer",
};

/** Better Auth returns here from the emailed link with `?token=`, or `?error=` once it is spent. */
export default async function RecoverPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ token?: CustomerSearchParamValue; error?: CustomerSearchParamValue }>;
}>) {
  const enabled = isCustomerAuthEnabled();
  if (!enabled) notFound();
  const params = await searchParams;
  const token = singleSearchParam(params.token);
  const footer = <p><Link href="/account/sign-in" className={textLinkClass}>Back to sign in</Link></p>;

  if (token) {
    return (
      <AccountAuthShell
        title="Choose a new password"
        description="Saving it signs you out on every device."
        footer={footer}
      >
        <ResetPasswordForm token={token} />
      </AccountAuthShell>
    );
  }

  return (
    <AccountAuthShell
      title="Reset your password"
      description="Enter your email. We will send you a reset link."
      footer={footer}
    >
      <AccountForm
        mode="recover"
        enabled={enabled}
        providers={customerAuthProviderReadiness()}
        googleClientId={null}
        notice={singleSearchParam(params.error)
          ? "That link no longer works. Enter your email to get a new one."
          : undefined}
      />
    </AccountAuthShell>
  );
}
