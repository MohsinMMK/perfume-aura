import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AccountPage } from "@/components/account-page";
import { DeleteAccountForm } from "@/components/delete-account-form";
import { customerSignInHref, isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { singleSearchParam, type CustomerSearchParamValue } from "@/lib/customer-auth-settings";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Delete account",
  robots: noIndexRobots,
  // The emailed link lands here with a one-time token in its address.
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

/** The emailed deletion link lands here. Nothing is deleted until the customer confirms. */
export default async function DeleteAccountPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ token?: CustomerSearchParamValue }> }>) {
  if (!isCustomerAuthEnabled()) notFound();
  const token = singleSearchParam((await searchParams).token);
  if (!token) redirect("/account/settings");
  // Better Auth loads only when accounts are on.
  const { createCustomerAuth } = await import("@/lib/customer-auth");
  const session = await createCustomerAuth().api.getSession({ headers: await headers() });
  if (!session?.user) {
    redirect(customerSignInHref(`/account/delete?token=${encodeURIComponent(token)}`));
  }

  return (
    <AccountPage
      section="/account/settings"
      title="Delete your account?"
      description={<>This closes the account for <span className="break-words font-semibold text-[var(--aura-ink)]">{session.user.email}</span>.</>}
    >
      <DeleteAccountForm token={token} />
    </AccountPage>
  );
}
