import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Button } from "@perfume-aura/ui/components/button";
import { AccountPage } from "@/components/account-page";
import { ClaimOrderForm } from "@/components/claim-order-form";
import { linkActionClass, mainActionClass, pageTitleClass } from "@/components/link-styles";
import { OrderList } from "@/components/order-list";
import { SectionCard } from "@/components/section-card";
import { createCustomerAuth } from "@/lib/customer-auth";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { singleSearchParam, type CustomerSearchParamValue } from "@/lib/customer-auth-settings";
import { listCustomerOrders } from "@/lib/customer-orders";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Orders", robots: noIndexRobots };
export const dynamic = "force-dynamic";

export default async function OrdersPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ page?: CustomerSearchParamValue }> }>) {
  const enabled = isCustomerAuthEnabled();
  const session = enabled ? await createCustomerAuth().api.getSession({ headers: await headers() }) : null;

  if (!session?.user) {
    return (
      <>
        <h1 className={pageTitleClass}>Orders</h1>
        <p className="mt-4 leading-7 text-muted-foreground">Sign in to see your orders.</p>
        <Button render={<Link href="/account/sign-in?callbackURL=%2Faccount%2Forders" />} nativeButton={false} className={`mt-6 ${mainActionClass}`}>Sign in</Button>
      </>
    );
  }

  const requested = Number(singleSearchParam((await searchParams).page));
  const { orders, page, pageCount } = await listCustomerOrders(
    session.user.id,
    Number.isInteger(requested) ? requested : 1,
  );

  const pageLink = (target: number, label: string) => (
    <Button render={<Link href={`/account/orders?page=${target}`} prefetch={false} />} nativeButton={false} variant="link" className={linkActionClass}>{label}</Button>
  );

  return (
    <AccountPage section="/account/orders" title="Orders">
      <SectionCard title="Your orders">
        <OrderList orders={orders} />
        {pageCount > 1 ? (
          <nav aria-label="Order pages" className="mt-2 flex flex-wrap items-center gap-6 border-t border-border pt-3 text-sm">
            {page > 1 ? pageLink(page - 1, "Newer orders") : null}
            <span className="text-muted-foreground">Page {page} of {pageCount}</span>
            {page < pageCount ? pageLink(page + 1, "Older orders") : null}
          </nav>
        ) : null}
      </SectionCard>
      <ClaimOrderForm />
    </AccountPage>
  );
}
