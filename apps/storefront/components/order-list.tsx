import Link from "next/link";
import { Badge } from "@perfume-aura/ui/components/badge";
import { Button } from "@perfume-aura/ui/components/button";
import { Empty } from "@perfume-aura/ui/components/empty";
import type { listCustomerOrders } from "@/lib/customer-orders";
import { formatMoney } from "@/lib/money";
import { formatOrderDate } from "@/lib/order-time";
import { mainActionClass } from "./link-styles";

type ListedOrder = Awaited<ReturnType<typeof listCustomerOrders>>["orders"][number];

function itemSummary(items: ListedOrder["items"]): string {
  const shown = items.slice(0, 2)
    .map((item) => `${item.productName} ${item.sizeMl} ml${item.quantity > 1 ? ` × ${item.quantity}` : ""}`);
  const more = items.length - shown.length;
  return [...shown, ...(more > 0 ? [`${more} more`] : [])].join(", ");
}

/** Orders, newest first. Each row opens its order. */
export function OrderList({ orders }: Readonly<{ orders: readonly ListedOrder[] }>) {
  if (orders.length === 0) {
    return (
      <Empty className="border">
        <p className="text-lg font-semibold">No orders yet</p>
        <Button render={<Link href="/shop" />} nativeButton={false} className={mainActionClass}>Shop perfumes</Button>
      </Empty>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {orders.map((order) => (
        <li key={order.orderNumber}>
          <Link
            href={`/account/orders/${encodeURIComponent(order.orderNumber)}`}
            prefetch={false}
            className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-4 text-sm leading-6"
          >
            <strong className="min-w-0 break-words text-base group-hover:underline">{itemSummary(order.items)}</strong>
            <strong className="justify-self-end text-base">{formatMoney({ currency: "INR", amountMinor: order.totalAmountMinor })}</strong>
            <span className="min-w-0 break-words text-muted-foreground">{formatOrderDate(order.placedAt)} · {order.orderNumber}</span>
            <Badge variant="secondary" className="self-center justify-self-end">{order.statusLabel}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}
