import Link from "next/link";
import type { ReactNode } from "react";
import { accountFocus, accountMuted } from "./account-styles";

const accountSections = [
  ["/account", "Overview"],
  ["/account/orders", "Orders"],
  ["/account/delivery", "Addresses"],
  ["/account/settings", "Settings"],
] as const;

export type AccountSection = (typeof accountSections)[number][0];

/** The shared frame of a signed-in account page: section links, title, content. */
export function AccountPage({
  section,
  title,
  description,
  children,
}: Readonly<{
  section: AccountSection;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}>) {
  return (
    <div className="mx-auto max-w-5xl">
      <nav aria-label="Account sections" className="border-b border-black/20">
        <ul className="-mb-px flex flex-wrap gap-x-6">
          {accountSections.map(([href, label]) => (
            <li key={href}>
              <Link
                href={href}
                prefetch={false}
                aria-current={section === href ? "page" : undefined}
                className={`inline-flex min-h-11 min-w-11 items-center border-b-2 text-sm font-semibold ${accountFocus} ${section === href ? "border-[var(--aura-ink)]" : `border-transparent hover:text-[var(--aura-ink)] ${accountMuted}`}`}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <h1 className="mt-9 text-balance break-words font-display text-5xl leading-[0.95] sm:text-6xl">{title}</h1>
      {description ? <p className={`mt-4 max-w-2xl text-base leading-7 ${accountMuted}`}>{description}</p> : null}
      {children}
    </div>
  );
}
