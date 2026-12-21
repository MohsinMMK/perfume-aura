/** One look for every signed-in account page. */
export const accountFocus =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aura-ink)] focus-visible:ring-0";
export const accountMuted = "text-[var(--aura-text-muted-on-ivory)]";
export const accountPanel = "rounded-[var(--aura-radius)] border border-black/20 p-5";
export const accountPanelTitle = "font-display text-2xl";
export const accountSolidAction =
  `min-h-12 rounded-[var(--aura-radius)] bg-[var(--aura-ink)] px-6 text-[var(--aura-ivory)] hover:bg-black ${accountFocus}`;
export const accountOutlineAction =
  `min-h-11 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-4 text-[var(--aura-ink)] hover:bg-black/5 ${accountFocus}`;
export const accountInput =
  "min-h-12 rounded-[var(--aura-radius)] border-black/25 bg-transparent px-4 text-[var(--aura-ink)] placeholder:text-[#6f675d] focus-visible:border-[var(--aura-ink)] focus-visible:ring-black/15";
export const accountTextLink =
  `inline-flex min-h-11 items-center font-semibold underline underline-offset-4 ${accountFocus}`;
