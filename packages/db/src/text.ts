/** Trims optional text; blank or missing text is stored as null. */
export function emptyToNull(value: string | null | undefined): string | null {
  return value?.trim() || null;
}
