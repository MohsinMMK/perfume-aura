/**
 * What still stops a customer from buying, readable while the store is closed.
 * It names missing settings and never shows a value. It cannot prove that a
 * provider accepts the keys or that an email arrives: test those by hand.
 */
import { and, count, db, deliverableStateCodes, eq, inArray, shippingServiceability, sql } from "@perfume-aura/db";
import { resolveSmtp } from "@perfume-aura/db/smtp-policy";
import { resolveCashfreeConfiguration } from "./cashfree";
import { isCheckoutReleaseApproved, isOpsPricesEnabled, isPreviewCatalogEnabled, isPublicCatalogEnabled } from "./catalog-policy";
import { loadCommercePolicyIssues } from "./commerce-policy";
import { isCustomerAuthEnabled, resolveCustomerAuthSecret } from "./customer-auth-policy";
import { resolveInquiryRateLimitSecret } from "./inquiry-security";
import { resolvePolicyOperator } from "./policy-publication";
import { loadPublishedProducts } from "./public-catalog";

type Environment = Readonly<Record<string, string | undefined>>;
export type LaunchCheck = Readonly<{ name: string; isReady: boolean; missing: readonly string[] }>;
export type LaunchReadiness = Readonly<{
  /** Everything except the release switches. */
  isReadyToOpen: boolean;
  isOpen: boolean;
  checks: readonly LaunchCheck[];
  switches: Readonly<Record<string, boolean>>;
  publishedProductCount: number;
  purchasableSizeCount: number;
  deliverablePinCount: number;
  notes: readonly string[];
}>;

function check(name: string, missing: readonly string[]): LaunchCheck {
  return { name, isReady: missing.length === 0, missing };
}

function isAccepted(resolve: () => unknown): boolean {
  try {
    resolve();
    return true;
  } catch {
    return false;
  }
}

/** Settings checks only; no database, provider or network. */
export function launchEnvironmentChecks(environment: Environment): readonly LaunchCheck[] {
  const unset = (...names: string[]) => names.filter((name) => !environment[name]?.trim());
  const smtp = resolveSmtp({
    host: environment.CUSTOMER_SMTP_HOST,
    port: environment.CUSTOMER_SMTP_PORT,
    secure: environment.CUSTOMER_SMTP_SECURE,
    user: environment.CUSTOMER_SMTP_USER,
    password: environment.CUSTOMER_SMTP_PASSWORD,
    from: environment.CUSTOMER_SMTP_FROM,
  });
  const smtpNames = unset("CUSTOMER_SMTP_HOST", "CUSTOMER_SMTP_PORT", "CUSTOMER_SMTP_SECURE", "CUSTOMER_SMTP_USER", "CUSTOMER_SMTP_PASSWORD", "CUSTOMER_SMTP_FROM");
  const cashfreeNames = unset("CASHFREE_CLIENT_ID", "CASHFREE_CLIENT_SECRET");
  return [
    check("Cashfree payments", [
      ...cashfreeNames,
      ...(environment.CASHFREE_ENV === "production" ? [] : ["CASHFREE_ENV must be production"]),
      ...(Number(environment.CASHFREE_PAYMENT_TTL_MINUTES) === 20 ? [] : ["CASHFREE_PAYMENT_TTL_MINUTES must be 20"]),
      ...(cashfreeNames.length > 0 || isAccepted(() => resolveCashfreeConfiguration(environment)) ? [] : ["Cashfree settings are not accepted"]),
      ...unset("STOREFRONT_PAYMENT_FINALIZER_DATABASE_URL"),
    ]),
    check("Customer email", smtp.ok ? [] : smtpNames.length > 0 ? smtpNames : [`CUSTOMER_SMTP settings are not accepted (${smtp.problem})`]),
    check("Customer sign-in", isAccepted(() => resolveCustomerAuthSecret(environment)) ? [] : ["CUSTOMER_AUTH_SECRET must be at least 32 characters"]),
    // Without both, the cart answers every request however many one address sends.
    check("Request limits", [
      ...(isAccepted(() => resolveInquiryRateLimitSecret(environment)) ? [] : ["STOREFRONT_INQUIRY_RATE_LIMIT_SECRET must be at least 32 characters"]),
      ...unset("STOREFRONT_INQUIRY_TRUSTED_IP_HEADER"),
    ]),
    check("Policies", [
      ...unset("STOREFRONT_OPERATOR_LEGAL_NAME"),
      ...(environment.STOREFRONT_POLICIES_PUBLISHED === "true" ? [] : ["STOREFRONT_POLICIES_PUBLISHED must be true"]),
      ...(resolvePolicyOperator({ ...environment, STOREFRONT_POLICIES_PUBLISHED: "true" }) || !environment.STOREFRONT_OPERATOR_LEGAL_NAME?.trim() ? [] : ["STOREFRONT_OPERATOR_LEGAL_NAME is not accepted"]),
    ]),
  ];
}

export async function loadLaunchReadiness(environment: Environment = process.env): Promise<LaunchReadiness> {
  const [products, policyIssues, pins] = await Promise.all([
    loadPublishedProducts(),
    loadCommercePolicyIssues(),
    db.select({ total: count() }).from(shippingServiceability).where(and(
      eq(shippingServiceability.active, true),
      inArray(shippingServiceability.stateCode, [...deliverableStateCodes]),
      sql`${shippingServiceability.courier} IS NOT NULL`,
    )),
  ]);
  const purchasableSizeCount = products.flatMap((product) => product.variants).filter((variant) => variant.purchasable).length;
  const deliverablePinCount = pins[0]?.total ?? 0;
  const checks = [
    ...launchEnvironmentChecks(environment),
    check("Commerce settings in Ops", policyIssues),
    check("Products", purchasableSizeCount > 0 ? [] : [products.length > 0 ? "No published product is in stock" : "No product is published"]),
    check("Delivery PIN codes", deliverablePinCount > 0 ? [] : ["No active Telangana PIN code"]),
  ];
  const switches = {
    STOREFRONT_CUSTOMER_AUTH_ENABLED: isCustomerAuthEnabled(environment),
    STOREFRONT_PUBLIC_RELEASE: isPublicCatalogEnabled(environment),
    STOREFRONT_CHECKOUT_RELEASE_APPROVED: isCheckoutReleaseApproved(environment),
  };
  const isReadyToOpen = checks.every((item) => item.isReady);
  return {
    isReadyToOpen,
    isOpen: isReadyToOpen && Object.values(switches).every(Boolean),
    checks,
    switches,
    publishedProductCount: products.length,
    purchasableSizeCount,
    deliverablePinCount,
    notes: [
      `Opening the public catalog replaces the preview list with the ${products.length} published product(s).`,
      ...(isPreviewCatalogEnabled(environment) ? ["STOREFRONT_PREVIEW_CATALOG must be false before launch."] : []),
      ...(isOpsPricesEnabled(environment) ? ["STOREFRONT_OPS_PRICES covers the preview list only. The public catalog always uses Ops prices."] : []),
      "Not checked here: the Cashfree webhook and a real payment, email delivery, Shiprocket, and the maintenance schedule.",
    ],
  };
}
