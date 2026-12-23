import { perfumeAuraStorePhoneUrl } from "@/lib/store-location";
import { whatsappContactUrl } from "@/lib/whatsapp-contact";

const actionClassName =
  "inline-flex min-h-14 items-center justify-center rounded-[var(--aura-radius)] border border-[color:rgb(245_228_199_/_55%)] px-6 font-display text-xl transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]";

/** The two ways to reach the store that work today, on a dark section. */
export function StoreContactActions({ className = "" }: Readonly<{ className?: string }>) {
  return (
    <div className={`grid max-w-md gap-3 sm:grid-cols-2 ${className}`}>
      <a href={perfumeAuraStorePhoneUrl} className={actionClassName}>Call the store</a>
      <a href={whatsappContactUrl} target="_blank" rel="noreferrer" className={actionClassName}>
        WhatsApp
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  );
}
