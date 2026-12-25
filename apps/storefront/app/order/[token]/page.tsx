import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@perfume-aura/ui/components/button";
import { linkActionClass, pageTitleClass, textLinkClass } from "@/components/link-styles";
import { OrderItems, OrderTimeline, OrderTotals, ShipmentTracking } from "@/components/order-tracking";
import { SectionCard } from "@/components/section-card";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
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
  const accounts = isCustomerAuthEnabled();

  return (
    <section className="dark min-h-[75svh] bg-background px-5 pb-20 pt-28 sm:px-8 lg:px-12 lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-3xl">
        <h1 className={pageTitleClass}>{headings[order.status] ?? "Thank you."}</h1>
        <p className="mt-3 leading-7 text-muted-foreground">Order <span className="break-all">{order.orderNumber}</span> · {formatOrderTime(order.placedAt)} · {order.statusLabel}</p>
        <div className="mt-8 grid gap-4">
          <SectionCard title="Tracking">
            {order.shipment ? <ShipmentTracking shipment={order.shipment} /> : null}
            <OrderTimeline timeline={order.timeline} />
          </SectionCard>
          <SectionCard title="Items">
            <OrderItems items={order.lines} />
            <OrderTotals
              total={formatMoney({ currency: "INR", amountMinor: order.totalAmountMinor })}
              payment={["Payment", order.paymentLabel]}
            />
          </SectionCard>
          <SectionCard title="Help">
            <Button render={<a href={`mailto:support@perfumeaura.com?subject=${encodeURIComponent(`Order ${order.orderNumber}`)}`} />} nativeButton={false} variant="link" className={linkActionClass}>Email us about this order</Button>
            {accounts ? (
              <p className="text-sm leading-6 text-muted-foreground">
                To see it with your other orders, copy this page&apos;s address into <Link href="/account/orders" prefetch={false} className={textLinkClass}>Orders in your account</Link>.
              </p>
            ) : null}
          </SectionCard>
        </div>
      </div>
    </section>
  );
}
