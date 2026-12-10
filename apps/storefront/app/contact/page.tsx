import type { Metadata } from "next";
import { GatedInquiryForm } from "@/components/gated-inquiry-form";
import { StoreVisitSection } from "@/components/store-visit-section";
import { resolvePublicSupportConfig } from "@/lib/support-config";
import { createShareMetadata } from "@/lib/seo";
import { perfumeAuraStorePhoneDisplay, perfumeAuraStorePhoneUrl } from "@/lib/store-location";
import { whatsappContactUrl } from "@/lib/whatsapp-contact";

const title = "Contact the Kondapur store";
const description =
  "Call or WhatsApp Perfume Aura on +91 95495 49060, or visit the perfume store on Masjid Banda Road, Kondapur, Hyderabad.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/contact" },
  ...createShareMetadata({ path: "/contact", title, description }),
};

const contactActionClassName =
  "inline-flex min-h-14 items-center justify-center rounded-[var(--aura-radius)] border border-[color:rgb(245_228_199_/_55%)] px-6 font-display text-xl transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]";

export default function ContactPage() {
  const enabled = process.env.STOREFRONT_INQUIRIES_ENABLED === "true";
  const support = enabled ? resolvePublicSupportConfig() : null;
  return (
    <>
    <section className="bg-[var(--aura-ink)] px-[var(--aura-gutter)] pb-24 pt-28 text-[var(--aura-ivory)] lg:px-[var(--aura-gutter-lg)] lg:pt-32">
      <div className="mx-auto max-w-[82rem] text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--aura-text-muted-on-ink)]">We are listening</p>
        <h1 data-motion-copy className="font-display mt-5 text-[clamp(7rem,19vw,18rem)] leading-[0.68]">Contact</h1>
        <p className="mx-auto mt-8 max-w-xl text-sm leading-7 text-[color:rgb(245_228_199_/_68%)]">{enabled ? "Share your question and our support team will reply through the approved contact channel." : `Call or message the store on ${perfumeAuraStorePhoneDisplay}, or visit us in Kondapur, Hyderabad. The address and directions are below.`}</p>
        {support ? <div className="mx-auto mt-8 grid max-w-3xl gap-3 border-y border-dashed border-[color:var(--aura-rule)] py-5 text-sm sm:grid-cols-3"><a className="underline-offset-4 hover:underline" href={`mailto:${support.email}`}>{support.email}</a><a className="underline-offset-4 hover:underline" href={`tel:${support.phone}`}>{support.phone}</a><a className="underline-offset-4 hover:underline" href={`https://wa.me/${support.whatsapp.slice(1)}`}>WhatsApp · {support.hours}</a></div> : null}
        {enabled ? (
          <div className="mx-auto mt-16 max-w-3xl text-left">
            <GatedInquiryForm kind="contact" enabled />
          </div>
        ) : (
          <div className="mx-auto mt-10 grid max-w-md gap-3 sm:grid-cols-2">
            <a href={perfumeAuraStorePhoneUrl} className={contactActionClassName}>Call the store</a>
            <a href={whatsappContactUrl} target="_blank" rel="noreferrer" className={contactActionClassName}>
              WhatsApp
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        )}
      </div>
    </section>
    <StoreVisitSection />
    </>
  );
}
