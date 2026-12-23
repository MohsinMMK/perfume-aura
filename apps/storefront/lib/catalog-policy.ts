export function isPreviewCatalogEnabled(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return (
    environment.STOREFRONT_PREVIEW_CATALOG === "true" ||
    environment.NODE_ENV === "development"
  );
}

export function isPublicCatalogEnabled(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return environment.STOREFRONT_PUBLIC_RELEASE === "true";
}

/** Listing prices come from Ops. The public release has its own price query. */
export function isOpsPricesEnabled(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return environment.STOREFRONT_OPS_PRICES === "true" &&
    !isPublicCatalogEnabled(environment);
}

/** The environment half of the checkout gate; `checkout_enabled` is the other. */
export function isCheckoutReleaseApproved(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return isPublicCatalogEnabled(environment) &&
    environment.STOREFRONT_CHECKOUT_RELEASE_APPROVED === "true";
}
