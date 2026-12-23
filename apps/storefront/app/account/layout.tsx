import type { ReactNode } from "react";
import { HeaderBand } from "@/components/header-band";

export default function AccountLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className="relative min-h-[100svh] bg-[var(--aura-ivory)] px-5 pb-20 pt-28 text-[var(--aura-ink)] sm:px-8 lg:px-12 lg:pb-28 lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-6xl">{children}</div>
    </section>
  );
}
