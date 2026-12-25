import { headers } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import { Alert, AlertDescription } from "@perfume-aura/ui/components/alert";
import { Button } from "@perfume-aura/ui/components/button";
import { AccountPage as AccountFrame } from "@/components/account-page";
import { linkActionClass, mainActionClass, pageTitleClass } from "@/components/link-styles";
import { OrderList } from "@/components/order-list";
import { SectionCard } from "@/components/section-card";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { addressLines } from "@/lib/delivery-address";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Account", robots: noIndexRobots };
export const dynamic = "force-dynamic";

const recentOrders = 3;

/** Better Auth and the database load only when accounts are on. */
async function loadOverview() {
  const [{ createCustomerAuth }, { listCustomerOrders }, { listCustomerAddresses }] = await Promise.all([
    import("@/lib/customer-auth"),
    import("@/lib/customer-orders"),
    import("@/lib/customer-addresses"),
  ]);
  const session = await createCustomerAuth().api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  const [{ orders, total }, addresses] = await Promise.all([
    listCustomerOrders(session.user.id),
    listCustomerAddresses(session.user.id),
  ]);
  return { session, orders: orders.slice(0, recentOrders), total, address: addresses[0] };
}

const sectionLink = (href: string, label: string) => (
  <Button render={<Link href={href} prefetch={false} />} nativeButton={false} variant="link" className={linkActionClass}>{label}</Button>
);

export default async function AccountPage() {
  const enabled = isCustomerAuthEnabled();
  const overview = enabled ? await loadOverview() : null;

  if (overview) {
    const { session, orders, total, address } = overview;
    const firstName = session.user.name.trim().split(/\s+/u)[0];
    return (
      <AccountFrame section="/account" title={firstName ? `Welcome, ${firstName}` : "Your account"}>
        <SectionCard title="Recent orders" action={total > orders.length ? sectionLink("/account/orders", "All orders") : null}>
          <OrderList orders={orders} />
        </SectionCard>
        <div className="grid gap-4 md:grid-cols-2">
          <SectionCard title={address ? "Default address" : "Addresses"} action={sectionLink("/account/delivery", address ? "Change" : "Add")}>
            {address ? (
              <address className="break-words text-sm not-italic leading-6">
                <strong className="block font-semibold">{address.recipientName}</strong>
                {addressLines(address).map((line) => <span key={line} className="block">{line}</span>)}
                <span className="block">{address.phone}</span>
              </address>
            ) : (
              <p className="text-sm leading-6 text-muted-foreground">No saved address yet.</p>
            )}
          </SectionCard>
          <SectionCard title="Your details" action={sectionLink("/account/settings", "Settings")}>
            <p className="break-words text-sm leading-6">
              <strong className="block font-semibold">{session.user.name}</strong>
              <span className="break-all">{session.user.email}</span>
            </p>
          </SectionCard>
        </div>
      </AccountFrame>
    );
  }

  return (
    <>
      <h1 className={pageTitleClass}>Your account</h1>
      <p className="mt-4 leading-7 text-muted-foreground">Sign in to check out, see your orders and save addresses.</p>
      {!enabled ? (
        <Alert role="status" className="mt-6 max-w-xl"><AlertDescription>Accounts are not open yet.</AlertDescription></Alert>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button render={<Link href="/account/sign-in" />} nativeButton={false} className={mainActionClass}>Sign in</Button>
        {enabled ? (
          <Button render={<Link href="/account/register" />} nativeButton={false} variant="outline" className={mainActionClass}>Create account</Button>
        ) : null}
      </div>
    </>
  );
}
