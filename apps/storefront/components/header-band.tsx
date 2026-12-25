/** Dark strip behind the site header, so page text scrolls out of sight under it. */
export function HeaderBand() {
  return <div aria-hidden="true" className="fixed inset-x-0 top-0 z-40 h-[5.5rem] bg-[var(--aura-ink)]" />;
}
