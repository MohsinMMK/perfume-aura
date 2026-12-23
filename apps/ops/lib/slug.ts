/**
 * Generate a URL-safe slug from a product name.
 * Uniqueness is enforced by the DB unique constraint; callers may append a suffix.
 */
export function slugify(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return base.length > 0 ? base : "product";
}

/** Short random suffix for slug collisions (hex, 6 chars). */
export function shortId(length = 6): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, length);
}

/** An item code for one size, such as PA-NIGOUD-50, when nobody types their own. */
export function suggestItemCode(name: string, sizeMl: number): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, "").slice(0, 3))
    .filter(Boolean)
    .join("")
    .toUpperCase()
    .slice(0, 8);
  return `PA-${initials || "NEW"}-${sizeMl}`;
}
