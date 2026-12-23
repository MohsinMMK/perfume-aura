/** Dark strip behind the cream site header, for pages whose own background is cream. */
export function HeaderBand() {
  return <div aria-hidden="true" className="fixed inset-x-0 top-0 z-40 h-[5.5rem] bg-[var(--aura-ink)]" />;
}
