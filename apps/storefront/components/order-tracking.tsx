import type { CustomerShipmentView, CustomerTimelineEntry } from "@/lib/customer-order-tracking";
import { formatOrderTime } from "@/lib/order-time";

const linkClass =
  "inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)]";

/** Order progress for customers: friendly labels and times only. */
export function OrderTimeline({ timeline }: Readonly<{ timeline: readonly CustomerTimelineEntry[] }>) {
  if (timeline.length === 0) {
    return <p className="mt-3 text-sm text-[#6a6258]">Progress appears here once your order is placed.</p>;
  }
  return (
    <ol className="mt-3 border-l border-dashed border-black/35 pl-5">
      {timeline.map((entry) => (
        <li
          key={`${entry.label}-${entry.at.toISOString()}`}
          className="relative pb-5 text-sm before:absolute before:-left-[1.43rem] before:top-1 before:size-2 before:rounded-full before:bg-[var(--aura-ink)]"
        >
          <strong>{entry.label}</strong>
          <time dateTime={entry.at.toISOString()} className="mt-1 block text-[#6a6258]">
            {formatOrderTime(entry.at)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/** Delivery status, courier, AWB and the courier's tracking page. */
export function ShipmentTracking({ shipment }: Readonly<{ shipment: CustomerShipmentView }>) {
  return (
    <dl className="mt-3 grid gap-2 text-sm">
      <div>
        <dt className="text-[#6a6258]">Status</dt>
        <dd className="font-semibold">{shipment.statusLabel}</dd>
      </div>
      {shipment.courier ? (
        <div>
          <dt className="text-[#6a6258]">Courier</dt>
          <dd>{shipment.courier}</dd>
        </div>
      ) : null}
      {shipment.trackingNumber ? (
        <div>
          <dt className="text-[#6a6258]">Tracking number</dt>
          <dd className="break-all">{shipment.trackingNumber}</dd>
        </div>
      ) : null}
      {shipment.trackingUrl ? (
        <div>
          <dt className="sr-only">Tracking link</dt>
          <dd>
            <a href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
              Track with {shipment.courier ?? "the courier"}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
