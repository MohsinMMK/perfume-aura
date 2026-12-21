/**
 * A full page load. The header reads the session once, when it mounts, so any
 * step that ends or replaces a session has to reload instead of navigating.
 */
export function loadPage(path: `/${string}`): void {
  window.location.assign(path);
}
