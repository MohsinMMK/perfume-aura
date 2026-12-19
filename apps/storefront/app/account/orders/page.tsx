import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Button } from "@perfume-aura/ui/components/button";
import { ClaimOrderForm } from "@/components/claim-order-form";
import { createCustomerAuth } from "@/lib/customer-auth";
import { listCustomerOrders } from "@/lib/customer-orders";
import { formatMoney } from "@/lib/money";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Orders", robots: noIndexRobots };
export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const enabled = isCustomerAuthEnabled();
  const session = enabled ? await createCustomerAuth().api.getSession({ headers: await headers() }) : null;
  const orders = session?.user ? await listCustomerOrders(session.user.id) : [];
  return <><p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Customer account</p><h1 className="mt-3 font-display text-6xl sm:text-8xl">Orders</h1>{!session?.user ? <div className="mt-7"><p className="text-sm leading-6 text-[#5f584f]">Sign in with a verified customer account to view and claim historical orders.</p><Button render={<Link href="/account/sign-in?callbackURL=%2Faccount%2Forders" />} nativeButton={false} className="mt-5 min-h-12 rounded-none">Sign in</Button></div> : <><ul className="mt-8 divide-y divide-black/15 border-y border-black/15">{orders.map((order) => <li key={order.orderNumber}><Link href={`/account/orders/${encodeURIComponent(order.orderNumber)}`} className="grid min-h-16 items-center gap-2 py-4 text-sm outline-offset-4 sm:grid-cols-4"><strong>{order.orderNumber}</strong><span className="capitalize">{order.status}</span><span className="capitalize">{order.paymentState.replaceAll("_", " ")}</span><span className="sm:text-right">{formatMoney({ currency: "INR", amountMinor: order.totalAmountMinor })}</span></Link></li>)}</ul>{orders.length === 0 ? <p className="mt-6 text-sm text-[#5f584f]">No account orders yet.</p> : null}<ClaimOrderForm /></>}</>;
}
