import type { ReactNode } from "react";
import { Button } from "@perfume-aura/ui/components/button";
import type { CustomerShipmentView, CustomerTimelineEntry } from "@/lib/customer-order-tracking";
import { formatMoney } from "@/lib/money";
import { formatOrderTime } from "@/lib/order-time";
import { mainActionClass } from "./link-styles";

/** Order progress for customers: friendly labels and times only. */
export function OrderTimeline({ timeline }: Readonly<{ timeline: readonly CustomerTimelineEntry[] }>) {
  if (timeline.length === 0) {
    return <p className="text-sm text-muted-foreground">Progress appears here once your order is placed.</p>;
  }
  return (
    <ol className="ml-1 border-l border-input pl-5">
      {timeline.map((entry) => (
        <li
          key={`${entry.label}-${entry.at.toISOString()}`}
          className="relative pb-5 text-sm before:absolute before:-left-[1.53rem] before:top-1.5 before:size-2 before:rounded-full before:bg-primary last:pb-0"
        >
          <strong className="font-semibold">{entry.label}</strong>
          <time dateTime={entry.at.toISOString()} className="mt-0.5 block text-muted-foreground">
            {formatOrderTime(entry.at)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/** Delivery status, courier, AWB and the courier's tracking page. */
export function ShipmentTracking({ shipment }: Readonly<{ shipment: CustomerShipmentView }>) {
  const facts = [
    ["Status", shipment.statusLabel],
    ["Courier", shipment.courier],
    ["Tracking number", shipment.trackingNumber],
  ] as const;
  return (
    <div className="mb-6 grid gap-4 border-b border-border pb-6">
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        {facts.map(([label, value]) => value ? (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-all font-semibold">{value}</dd>
          </div>
        ) : null)}
      </dl>
      {shipment.trackingUrl ? (
        <Button render={<a href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" />} nativeButton={false} className={`w-fit ${mainActionClass}`}>
          Track with {shipment.courier ?? "the courier"}
          <span className="sr-only"> (opens in a new tab)</span>
        </Button>
      ) : null}
    </div>
  );
}

type OrderItem = Readonly<{ id: string; productName: string; sizeMl: number; quantity: number; lineTotalAmountMinor: number }>;

export function OrderItems<Item extends OrderItem>({
  items,
  after,
}: Readonly<{ items: readonly Item[]; after?: (item: Item) => ReactNode }>) {
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.id} className="py-4 text-sm first:pt-0">
          <div className="flex justify-between gap-4">
            <strong className="min-w-0 break-words font-semibold">{item.productName}</strong>
            <strong className="font-semibold">{formatMoney({ currency: "INR", amountMinor: item.lineTotalAmountMinor })}</strong>
          </div>
          <p className="mt-1 text-muted-foreground">{item.sizeMl} ml · Qty {item.quantity}</p>
          {after?.(item)}
        </li>
      ))}
    </ul>
  );
}

type TotalRow = readonly [label: string, value: string];

export function OrderTotals({
  rows = [],
  total,
  payment,
}: Readonly<{ rows?: readonly (TotalRow | false)[]; total: string; payment: TotalRow }>) {
  return (
    <dl className="grid gap-2 border-t border-border pt-4 text-sm">
      {rows.map((row) => row ? (
        <div key={row[0]} className="flex justify-between gap-4"><dt>{row[0]}</dt><dd>{row[1]}</dd></div>
      ) : null)}
      <div className="flex justify-between gap-4 text-base font-semibold"><dt>Total</dt><dd>{total}</dd></div>
      <div className="flex justify-between gap-4 text-muted-foreground"><dt>{payment[0]}</dt><dd>{payment[1]}</dd></div>
    </dl>
  );
}
