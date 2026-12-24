import type { ReactNode } from "react";

export function AccountAuthShell({
  title,
  description,
  children,
  footer,
}: Readonly<{
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
}>) {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(22rem,28rem)] lg:gap-20">
      <div className="max-w-xl lg:pt-5">
        <h1 className="max-w-[12ch] text-balance font-display text-5xl leading-[0.92] tracking-[-0.02em] sm:text-6xl">
          {title}
        </h1>
        <p className="mt-5 max-w-[58ch] text-base leading-7 text-[var(--aura-text-muted-on-ivory)]">
          {description}
        </p>
      </div>

      <div className="self-start border-t border-black/20 pt-7 lg:mt-2">
        {children}
        <div className="mt-7 border-t border-black/15 pt-5 text-sm leading-6 text-[var(--aura-text-muted-on-ivory)]">
          {footer}
        </div>
      </div>
    </div>
  );
}
