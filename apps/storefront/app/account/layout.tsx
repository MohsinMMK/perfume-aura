import type { ReactNode } from "react";
import { HeaderBand } from "@/components/header-band";

export default function AccountLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className="dark relative min-h-[100svh] bg-background px-5 pb-20 pt-28 sm:px-8 lg:px-12 lg:pb-28 lg:pt-32">
      <HeaderBand />
      <div className="mx-auto max-w-5xl">{children}</div>
    </section>
  );
}
