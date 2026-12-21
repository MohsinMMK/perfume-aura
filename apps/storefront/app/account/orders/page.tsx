import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Button } from "@perfume-aura/ui/components/button";
import { AccountPage } from "@/components/account-page";
import {
  accountFocus,
  accountMuted,
  accountSolidAction,
  accountTextLink,
} from "@/components/account-styles";
import { ClaimOrderForm } from "@/components/claim-order-form";
import { createCustomerAuth } from "@/lib/customer-auth";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { singleSearchParam, type CustomerSearchParamValue } from "@/lib/customer-auth-settings";
import { listCustomerOrders } from "@/lib/customer-orders";
import { formatMoney } from "@/lib/money";
import { formatOrderDate } from "@/lib/order-time";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Orders", robots: noIndexRobots };
export const dynamic = "force-dynamic";

function itemSummary(items: readonly Readonly<{ productName: string; sizeMl: number; quantity: number }>[]): string {
  const shown = items.slice(0, 2)
    .map((item) => `${item.productName} ${item.sizeMl} ml${item.quantity > 1 ? ` × ${item.quantity}` : ""}`);
  const more = items.length - shown.length;
  return [...shown, ...(more > 0 ? [`${more} more`] : [])].join(", ");
}

export default async function OrdersPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ page?: CustomerSearchParamValue }> }>) {
  const enabled = isCustomerAuthEnabled();
  const session = enabled ? await createCustomerAuth().api.getSession({ headers: await headers() }) : null;

  if (!session?.user) {
    return (
      <div className="mx-auto max-w-5xl">
        <h1 className="font-display text-5xl leading-[0.95] sm:text-6xl">Orders</h1>
        <p className={`mt-5 max-w-2xl text-base leading-7 ${accountMuted}`}>Sign in to see your orders and follow their delivery.</p>
        <Button render={<Link href="/account/sign-in?callbackURL=%2Faccount%2Forders" />} nativeButton={false} className={`mt-6 ${accountSolidAction}`}>Sign in</Button>
      </div>
    );
  }

  const requested = Number(singleSearchParam((await searchParams).page));
  const { orders, page, pageCount, total } = await listCustomerOrders(
    session.user.id,
    Number.isInteger(requested) ? requested : 1,
  );

  return (
    <AccountPage
      section="/account/orders"
      title="Orders"
      description={total > 0 ? "Open an order to follow its delivery, get help or ask for a return." : undefined}
    >
      {orders.length === 0 ? (
        <div className="mt-8 rounded-[var(--aura-radius)] border border-dashed border-black/30 px-6 py-14 text-center">
          <h2 className="font-display text-3xl">No orders yet</h2>
          <p className={`mt-2 text-sm leading-6 ${accountMuted}`}>Your orders appear here once you check out.</p>
          <Button render={<Link href="/shop" />} nativeButton={false} className={`mt-6 ${accountSolidAction}`}>Explore the collection</Button>
        </div>
      ) : (
        <ul className="mt-8 divide-y divide-black/15 border-y border-black/20">
          {orders.map((order) => (
            <li key={order.orderNumber}>
              <Link
                href={`/account/orders/${encodeURIComponent(order.orderNumber)}`}
                prefetch={false}
                className={`grid gap-x-6 gap-y-1 py-5 text-sm leading-6 hover:bg-black/[0.03] sm:grid-cols-[minmax(0,1fr)_auto] ${accountFocus}`}
              >
                <span className="min-w-0">
                  <strong className="block text-base">{order.statusLabel}</strong>
                  <span className="block break-words">{itemSummary(order.items)}</span>
                  <span className={`block break-all ${accountMuted}`}>{order.orderNumber} · {formatOrderDate(order.placedAt)}</span>
                </span>
                <strong className="text-base sm:text-right">{formatMoney({ currency: "INR", amountMinor: order.totalAmountMinor })}</strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {pageCount > 1 ? (
        <nav aria-label="Order pages" className="mt-4 flex flex-wrap items-center gap-6 text-sm">
          {page > 1 ? <Link href={`/account/orders?page=${page - 1}`} prefetch={false} className={accountTextLink}>Newer orders</Link> : null}
          <span className={accountMuted}>Page {page} of {pageCount}</span>
          {page < pageCount ? <Link href={`/account/orders?page=${page + 1}`} prefetch={false} className={accountTextLink}>Older orders</Link> : null}
        </nav>
      ) : null}
      <ClaimOrderForm />
    </AccountPage>
  );
}
