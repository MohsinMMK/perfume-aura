import Link from "next/link";
import type { ReactNode } from "react";
import { pageTitleClass } from "./link-styles";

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
    <>
      <nav aria-label="Account sections" className="border-b border-border">
        <ul className="-mb-px flex flex-wrap gap-x-6">
          {accountSections.map(([href, label]) => (
            <li key={href}>
              <Link
                href={href}
                prefetch={false}
                aria-current={section === href ? "page" : undefined}
                className="inline-flex min-h-11 min-w-11 items-center border-b-2 border-transparent text-sm font-semibold text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <h1 className={`mt-8 ${pageTitleClass}`}>{title}</h1>
      {description ? <p className="mt-3 max-w-2xl leading-7 text-muted-foreground">{description}</p> : null}
      <div className="mt-8 grid gap-4">{children}</div>
    </>
  );
}
