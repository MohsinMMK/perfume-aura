import { createHash } from "node:crypto";
import {
  and,
  availableToOrder,
  checkoutSessions,
  commerceCartItems,
  commerceCarts,
  commerceSettings,
  db,
  eq,
  inArray,
  isCheckoutTaxTreatment,
  lte,
  notExists,
  productMedia,
  productPublications,
  products,
  productVariants,
  sql,
  variantPrices,
} from "@perfume-aura/db";
import type { CartLine, CartSnapshot, UnavailableCartLine } from "./cart-store";
import { isCheckoutReleaseApproved } from "./catalog-policy";
import { isApprovedDeliveryCharge } from "./order-totals";

const cartLifetimeMilliseconds = 30 * 24 * 60 * 60 * 1_000;

function tokenDigest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function expiresAt(): Date {
  return new Date(Date.now() + cartLifetimeMilliseconds);
}

function publicMediaPath(storageKey: string): string {
  if (storageKey.startsWith("/") && !storageKey.startsWith("//")) return storageKey;
  return `/media/${encodeURI(storageKey).replaceAll("%2F", "/")}`;
}

/**
 * A browser-safe reference to the cart a snapshot was read from. Browsers send
 * it back with each change so a quantity counted from an older cart (another
 * tab, a rotated cookie) is not applied to the current one. It is one-way and
 * domain-separated from the stored digest and the successor token.
 */
export function durableCartReference(token: string): string {
  return createHash("sha256").update(`pa-cart-ref:${token}`).digest("base64url");
}

/** The cart is not active (checkout converted it), so its lines are frozen. */
export class DurableCartClosedError extends Error {
  constructor() {
    super("This cart is held by an open checkout");
    this.name = "DurableCartClosedError";
  }
}

/** The size cannot be bought in that quantity. Its message is for the shopper. */
export class DurableCartUnavailableError extends Error {
  constructor(reason: UnavailableCartLine["reason"]) {
    super(
      reason === "fewer_left"
        ? "We do not have that many of this size left. Choose fewer."
        : reason === "sold_out"
          ? "This size is sold out."
          : "This size is no longer sold.",
    );
    this.name = "DurableCartUnavailableError";
  }
}

/**
 * A cart converts when checkout starts and returns to active if that payment is
 * cancelled. Only a checkout that payment settlement completed retires the cart
 * for good, so only then must the browser be issued a fresh cart token.
 */
export async function isDurableCartSettled(token: string): Promise<boolean> {
  const [settled] = await db
    .select({ id: commerceCarts.id })
    .from(commerceCarts)
    .innerJoin(checkoutSessions, eq(checkoutSessions.cartId, commerceCarts.id))
    .where(and(
      eq(commerceCarts.tokenDigest, tokenDigest(token)),
      eq(commerceCarts.status, "converted"),
      eq(checkoutSessions.status, "completed"),
    ))
    .limit(1);
  return Boolean(settled);
}

/** `available` is undefined for a size that is not on sale at all. */
function unavailableReason(available: number | undefined): UnavailableCartLine["reason"] {
  if (available === undefined) return "not_sold";
  return available > 0 ? "fewer_left" : "sold_out";
}

/** Reading never saves a cart: crawlers and one-page visits would fill the table. */
export async function readDurableCart(token: string): Promise<CartSnapshot> {
  const [rows, savedRows, settingsRows] = await Promise.all([
    db
      .select({
        variantId: productVariants.id,
        productSlug: productPublications.publicSlug,
        productName: productPublications.publicName,
        imageStorageKey: productMedia.storageKey,
        sizeMl: productVariants.sizeMl,
        quantity: commerceCartItems.quantity,
        amountMinor: variantPrices.amountMinor,
        available: availableToOrder(productVariants.id),
      })
      .from(commerceCarts)
      .innerJoin(commerceCartItems, eq(commerceCartItems.cartId, commerceCarts.id))
      .innerJoin(productVariants, eq(productVariants.id, commerceCartItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(productPublications, eq(productPublications.productId, products.id))
      .innerJoin(variantPrices, eq(variantPrices.variantId, productVariants.id))
      .innerJoin(
        productMedia,
        and(
          eq(productMedia.productId, products.id),
          eq(productMedia.kind, "pack"),
          eq(productMedia.position, 0),
        ),
      )
      .where(
        and(
          eq(commerceCarts.tokenDigest, tokenDigest(token)),
          eq(products.status, "active"),
          eq(productVariants.status, "active"),
          eq(productPublications.status, "published"),
          eq(variantPrices.active, true),
          eq(variantPrices.currency, "INR"),
          sql`${variantPrices.approvedAt} IS NOT NULL`,
          sql`${variantPrices.approvalReference} IS NOT NULL`,
          sql`${productMedia.approvedAt} IS NOT NULL`,
          sql`${productMedia.approvalReference} IS NOT NULL`,
          sql`${productPublications.legalApprovedAt} IS NOT NULL`,
          sql`${productPublications.legalApprovalReference} IS NOT NULL`,
          sql`${productPublications.contentApprovedAt} IS NOT NULL`,
          sql`${productPublications.contentApprovalReference} IS NOT NULL`,
          sql`${productPublications.mediaApprovedAt} IS NOT NULL`,
          sql`${productPublications.mediaApprovalReference} IS NOT NULL`,
        ),
      ),
    // Every saved item, to tell the shopper about those that cannot be bought. A
    // cart held by an open checkout is left out: its own order holds the bottles.
    db
      .select({
        variantId: commerceCartItems.variantId,
        quantity: commerceCartItems.quantity,
        sizeMl: productVariants.sizeMl,
        publicName: productPublications.publicName,
      })
      .from(commerceCarts)
      .innerJoin(commerceCartItems, eq(commerceCartItems.cartId, commerceCarts.id))
      .innerJoin(productVariants, eq(productVariants.id, commerceCartItems.variantId))
      .leftJoin(productPublications, and(
        eq(productPublications.productId, productVariants.productId),
        eq(productPublications.status, "published"),
      ))
      .where(and(
        eq(commerceCarts.tokenDigest, tokenDigest(token)),
        eq(commerceCarts.status, "active"),
      )),
    db
      .select({
        checkoutEnabled: commerceSettings.checkoutEnabled,
        flatShippingAmountMinor: commerceSettings.flatShippingAmountMinor,
        freeShippingThresholdMinor: commerceSettings.freeShippingThresholdMinor,
        taxTreatment: commerceSettings.taxTreatment,
        taxPolicyApproved: commerceSettings.taxPolicyApproved,
        taxApprovalReference: commerceSettings.taxApprovalReference,
        catalogLegalApproved: commerceSettings.catalogLegalApproved,
        legalApprovalReference: commerceSettings.legalApprovalReference,
        supportChannel: commerceSettings.supportChannel,
        supportOperationsApproved: commerceSettings.supportOperationsApproved,
        shippingPolicyApproved: commerceSettings.shippingPolicyApproved,
        returnsPolicyApproved: commerceSettings.returnsPolicyApproved,
        cancellationPolicyApproved: commerceSettings.cancellationPolicyApproved,
      })
      .from(commerceSettings)
      .where(eq(commerceSettings.id, "primary"))
      .limit(1),
  ]);

  const availableByVariant = new Map(rows.map((row) => [row.variantId, Number(row.available)]));
  const lines: CartLine[] = rows.flatMap((row) =>
    row.productSlug && row.productName && Number(row.available) >= row.quantity
      ? [{
          variantId: row.variantId,
          productSlug: row.productSlug,
          productName: row.productName,
          image: publicMediaPath(row.imageStorageKey),
          sizeMl: row.sizeMl,
          quantity: row.quantity,
          unitPrice: { currency: "INR" as const, amountMinor: row.amountMinor },
        }]
      : [],
  );
  const shown = new Set(lines.map((line) => line.variantId));
  const unavailable: UnavailableCartLine[] = savedRows
    .filter((row) => !shown.has(row.variantId))
    .map((row) => ({
      variantId: row.variantId,
      productName: row.publicName ?? "Perfume",
      sizeMl: row.sizeMl,
      quantity: row.quantity,
      reason: unavailableReason(availableByVariant.get(row.variantId)),
    }));
  const settings = settingsRows[0];
  const checkoutEnabled =
    settings?.checkoutEnabled === true &&
    isApprovedDeliveryCharge(settings) &&
    isCheckoutTaxTreatment(settings.taxTreatment) &&
    settings.taxPolicyApproved && Boolean(settings.taxApprovalReference) &&
    settings.catalogLegalApproved && Boolean(settings.legalApprovalReference) &&
    Boolean(settings.supportChannel) && settings.supportOperationsApproved &&
    settings.shippingPolicyApproved && settings.returnsPolicyApproved &&
    settings.cancellationPolicyApproved &&
    isCheckoutReleaseApproved();

  return {
    cartRef: durableCartReference(token),
    lines,
    unavailable,
    subtotal: {
      currency: "INR",
      amountMinor: lines.reduce((sum, line) => sum + line.unitPrice.amountMinor * line.quantity, 0),
    },
    quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
    checkoutEnabled,
    checkoutBlockReason: checkoutEnabled
      ? ""
      : "Online checkout is not available yet.",
  };
}

export async function setDurableCartLine(
  token: string,
  variantId: string,
  quantity: number,
): Promise<CartSnapshot> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 10) {
    throw new Error("Quantity must be an integer from 0 to 10");
  }
  const digest = tokenDigest(token);

  await db.transaction(async (transaction) => {
    const lockedCart = { id: commerceCarts.id, status: commerceCarts.status };
    let [cart] = await transaction
      .select(lockedCart)
      .from(commerceCarts)
      .where(eq(commerceCarts.tokenDigest, digest))
      .for("update")
      .limit(1);
    if (!cart) {
      // A concurrent first write may create this cart; wait for it and lock it.
      [cart] = await transaction
        .insert(commerceCarts)
        .values({ tokenDigest: digest, status: "active", currency: "INR", expiresAt: expiresAt() })
        .onConflictDoNothing({ target: commerceCarts.tokenDigest })
        .returning(lockedCart);
      [cart] = cart ? [cart] : await transaction
        .select(lockedCart)
        .from(commerceCarts)
        .where(eq(commerceCarts.tokenDigest, digest))
        .for("update")
        .limit(1);
    }
    if (!cart) throw new Error("Cart could not be initialized");
    // Checkout converts the cart under this same row lock, so this read is
    // current: a change that waited on checkout must not land in its cart.
    if (cart.status !== "active") throw new DurableCartClosedError();

    if (quantity === 0) {
      await transaction
        .delete(commerceCartItems)
        .where(and(eq(commerceCartItems.cartId, cart.id), eq(commerceCartItems.variantId, variantId)));
    } else {
      const [variant] = await transaction
        .select({
          id: productVariants.id,
          available: availableToOrder(productVariants.id),
        })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .innerJoin(productPublications, eq(productPublications.productId, products.id))
        .innerJoin(variantPrices, eq(variantPrices.variantId, productVariants.id))
        .innerJoin(productMedia, and(
          eq(productMedia.productId, products.id),
          eq(productMedia.kind, "pack"),
          eq(productMedia.position, 0),
        ))
        .where(
          and(
            eq(productVariants.id, variantId),
            eq(productVariants.status, "active"),
            eq(products.status, "active"),
            eq(productPublications.status, "published"),
            eq(variantPrices.active, true),
            eq(variantPrices.currency, "INR"),
            sql`${variantPrices.approvedAt} IS NOT NULL`,
            sql`${variantPrices.approvalReference} IS NOT NULL`,
            sql`${productPublications.legalApprovedAt} IS NOT NULL`,
            sql`${productPublications.legalApprovalReference} IS NOT NULL`,
            sql`${productPublications.contentApprovedAt} IS NOT NULL`,
            sql`${productPublications.contentApprovalReference} IS NOT NULL`,
            sql`${productPublications.mediaApprovedAt} IS NOT NULL`,
            sql`${productPublications.mediaApprovalReference} IS NOT NULL`,
            sql`${productMedia.approvedAt} IS NOT NULL`,
            sql`${productMedia.approvalReference} IS NOT NULL`,
          ),
        )
        .limit(1);
      if (!variant || Number(variant.available) < quantity) {
        throw new DurableCartUnavailableError(
          unavailableReason(variant ? Number(variant.available) : undefined),
        );
      }
      await transaction
        .insert(commerceCartItems)
        .values({ cartId: cart.id, variantId, quantity })
        .onConflictDoUpdate({
          target: [commerceCartItems.cartId, commerceCartItems.variantId],
          set: { quantity, updatedAt: new Date() },
        });
    }
    await transaction
      .update(commerceCarts)
      .set({ expiresAt: expiresAt(), updatedAt: new Date() })
      .where(eq(commerceCarts.id, cart.id));
  });

  return readDurableCart(token);
}

/**
 * Deletes a batch of carts nobody has touched for their whole lifetime. A cart
 * a checkout was started from is history and stays.
 */
export async function deleteExpiredCarts(now = new Date(), limit = 500): Promise<number> {
  const expired = db.select({ id: commerceCarts.id }).from(commerceCarts)
    .where(and(
      lte(commerceCarts.expiresAt, now),
      notExists(db.select({ id: checkoutSessions.id }).from(checkoutSessions)
        .where(eq(checkoutSessions.cartId, commerceCarts.id))),
    ))
    .limit(limit);
  // The age is checked again in case the shopper came back since the list was read.
  const deleted = await db.delete(commerceCarts)
    .where(and(inArray(commerceCarts.id, expired), lte(commerceCarts.expiresAt, now)))
    .returning({ id: commerceCarts.id });
  return deleted.length;
}
