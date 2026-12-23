/** Ends a field hint when a blank field leaves the saved value as it is. */
export function keepHint(saved: string | null): string {
  return saved ? " Leave blank to keep the saved one." : "";
}
