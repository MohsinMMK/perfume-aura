"use client";

import { WhatsappIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { Money } from "@/lib/money";
import {
  createProductWhatsAppUrl,
  whatsappContactUrl,
} from "@/lib/whatsapp-contact";
import { captureStorefrontAction } from "@/lib/posthog-client";

// The floating action steps aside while a primary purchase control sits in
// the bottom right corner of the viewport it would otherwise cover.
const floatingActionCornerPx = 112;

export function WhatsAppContactAction() {
  const pathname = usePathname();
  const isProductPage = pathname.startsWith("/products/");
  const [covering, setCovering] = useState(false);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;

    let targets: readonly HTMLElement[] = [];
    let observer: IntersectionObserver | null = null;

    const connect = () => {
      observer?.disconnect();
      setCovering(false);
      if (targets.length === 0) return;
      const visible = new Set<Element>();
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) visible.add(entry.target);
            else visible.delete(entry.target);
          });
          setCovering(visible.size > 0);
        },
        {
          rootMargin: `${-Math.max(0, window.innerHeight - floatingActionCornerPx)}px 0px 0px ${-Math.max(0, window.innerWidth - floatingActionCornerPx)}px`,
        },
      );
      targets.forEach((target) => observer?.observe(target));
    };

    // The cart draws its button only once the cart has loaded, so the controls
    // to step aside for can change while the page stays the same.
    const findTargets = () => {
      const found = Array.from(
        document.querySelectorAll<HTMLElement>("[data-floating-action-avoid]"),
      );
      if (found.length === targets.length && found.every((target, index) => target === targets[index])) return;
      targets = found;
      connect();
    };

    findTargets();
    const main = document.getElementById("main-content");
    const changes = new MutationObserver(findTargets);
    if (main) changes.observe(main, { childList: true, subtree: true });
    window.addEventListener("resize", connect);
    return () => {
      changes.disconnect();
      window.removeEventListener("resize", connect);
      observer?.disconnect();
      setCovering(false);
    };
  }, [pathname]);

  return (
    <a
      href={whatsappContactUrl}
      target="_blank"
      rel="noreferrer"
      aria-label="Chat with Perfume Aura on WhatsApp"
      onClick={() => captureStorefrontAction("floating_action", "open_whatsapp")}
      data-covering={covering ? "true" : undefined}
      tabIndex={covering ? -1 : undefined}
      className={`aura-whatsapp-action${isProductPage ? " aura-whatsapp-action--product" : ""}`}
    >
      <span className="aura-whatsapp-label" aria-hidden="true">
        Chat on WhatsApp
      </span>
      <span className="aura-whatsapp-icon" aria-hidden="true">
        <HugeiconsIcon icon={WhatsappIcon} strokeWidth={1.8} />
      </span>
    </a>
  );
}

export function ProductWhatsAppAction({
  productName,
  sizeMl,
  quantity,
  unitPrice,
  totalPrice,
}: Readonly<{
  productName: string;
  sizeMl: number | null;
  quantity: number;
  unitPrice: Money | null;
  totalPrice: Money | null;
}>) {
  const productWhatsAppUrl = createProductWhatsAppUrl({
    productName,
    sizeMl,
    quantity,
    unitPrice,
    totalPrice,
  });

  return (
    <a
      href={productWhatsAppUrl}
      target="_blank"
      rel="noreferrer"
      aria-label={`Buy ${productName} through WhatsApp`}
      onClick={() => captureStorefrontAction("product_purchase", "open_whatsapp")}
      className="aura-cream-action mt-auto flex min-h-12 w-full items-center justify-between rounded-[var(--aura-radius)] px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ivory)] sm:mt-0 sm:min-h-14 sm:px-4"
    >
      <span className="font-display text-base tracking-[0.02em]">Buy through WhatsApp</span>
      <span className="flex items-center gap-2 font-display text-sm tracking-[0.03em]">
        <span className="grid size-8 place-items-center rounded-full bg-[#25d366] text-white" aria-hidden="true">
          <HugeiconsIcon icon={WhatsappIcon} strokeWidth={1.8} className="size-[1.15rem]" />
        </span>
      </span>
    </a>
  );
}
