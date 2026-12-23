import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { OrderTimeline, ShipmentTracking } from "@/components/order-tracking";
import { getOrderStatusByAccessToken } from "@/lib/customer-orders";
import { formatMoney } from "@/lib/money";
import { HeaderBand } from "@/components/header-band";
import { noIndexRobots } from "@/lib/seo";
import { formatOrderTime } from "@/lib/order-time";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order status", robots: noIndexRobots };

const headings: Readonly<Record<string, string>> = {
  pending: "We are waiting for payment confirmation.",
  shipped: "Your order is on its way.",
  delivered: "Your order was delivered.",
  cancelled: "This order is closed.",
  returned: "This order was returned.",
};

export default async function OrderStatusPage({
  params,
}: Readonly<{ params: Promise<{ token: string }> }>) {
  const { token } = await params;
  if (!process.env.DATABASE_URL) notFound();
  const order = await getOrderStatusByAccessToken(token);
  if (!order) notFound();

  return (
    <section className="min-h-[75svh] bg-[var(--aura-ivory)] px-5 pb-20 pt-28 text-[var(--aura-ink)] sm:px-8 lg:px-10 lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Private order status</p>
        <h1 className="mt-3 font-display text-5xl sm:text-7xl">{headings[order.status] ?? "Thank you."}</h1>
        <p className="mt-5 text-sm leading-6 text-[#5f584f]">Order {order.orderNumber} · placed {formatOrderTime(order.placedAt)}</p>
        <div className="mt-8 grid gap-4 border-y border-black/20 py-6 sm:grid-cols-3">
          <div><span className="text-xs uppercase tracking-[0.15em] text-[#6b6259]">Order</span><strong className="mt-1 block">{order.statusLabel}</strong></div>
          <div><span className="text-xs uppercase tracking-[0.15em] text-[#6b6259]">Payment</span><strong className="mt-1 block">{order.paymentLabel}</strong></div>
          <div><span className="text-xs uppercase tracking-[0.15em] text-[#6b6259]">Delivery</span><strong className="mt-1 block">{order.shipment?.statusLabel ?? "Not booked yet"}</strong></div>
        </div>
        <ul className="mt-7 divide-y divide-black/15 border-b border-black/15">
          {order.lines.map((line) => <li key={line.id} className="flex justify-between gap-4 py-4 text-sm"><span>{line.productName} · {line.sizeMl} ml × {line.quantity}</span><strong>{formatMoney({ currency: "INR", amountMinor: line.lineTotalAmountMinor })}</strong></li>)}
        </ul>
        <div className="mt-6 flex items-center justify-between text-lg"><span>Total</span><strong>{formatMoney({ currency: "INR", amountMinor: order.totalAmountMinor })}</strong></div>
        {order.shipment && (order.shipment.courier || order.shipment.trackingNumber) ? (
          <section className="mt-6 border border-black/20 p-4">
            <h2 className="font-display text-2xl">Delivery</h2>
            <ShipmentTracking shipment={order.shipment} />
          </section>
        ) : null}
        <h2 className="mt-8 font-display text-3xl">Progress</h2>
        <OrderTimeline timeline={order.timeline} />
        <Button render={<Link href="/shop" />} nativeButton={false} className="mt-8 min-h-12 rounded-[var(--aura-radius)] px-8">Continue shopping</Button>
        <p className="mt-6 text-sm leading-6 text-[#5f584f]">
          Need help with this order? Email <a href={`mailto:support@perfumeaura.com?subject=${encodeURIComponent(`Order ${order.orderNumber}`)}`} className="inline-flex min-h-11 items-center font-semibold text-[var(--aura-ink)] underline underline-offset-4">support@perfumeaura.com</a>.
        </p>
      </div>
    </section>
  );
}
