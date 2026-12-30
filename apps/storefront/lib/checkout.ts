import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  addressUnavailableMessage,
  checkoutInProgressMessage,
  checkoutPreparingMessage,
  CheckoutUserError,
  earlierDetailsOpenMessage,
  replayablePaymentSession,
  tooManyOpenCheckoutsMessage,
} from "./checkout-replay";
import {
  and,
  availableToOrder,
  checkoutSessions,
  commerceCartItems,
  commerceCarts,
  commerceOrderEvents,
  commerceOrderItems,
  commerceOrders,
  commerceSettings,
  db,
  DomainError,
  eq,
  inArray,
  indianStateNames,
  isCheckoutTaxTreatment,
  paymentAttempts,
  productMedia,
  productPublications,
  products,
  productVariants,
  reserveCheckoutStock,
  sql,
  variantPrices,
} from "@perfume-aura/db";
import { cashfreeOrderExpiryMilliseconds, createCashfreeOrder } from "./cashfree";
import { recoverCashfreePaymentBinding } from "./payment-binding-recovery";
import {
  bindCreatedCashfreePaymentAttempt,
  cancelCashfreePaymentAttempt,
} from "./payment-finalizer-client";
import { insertNamedColumns } from "./insert-named-columns";
import {
  checkoutCartSnapshotChanged,
  compareCheckoutCartSet,
} from "./checkout-cart-eligibility";
import { getCustomerAddress, saveCheckoutAddress } from "./customer-addresses";
import type { DeliveryAddress } from "./delivery-address";
import { deliveryAddressInputSchema } from "./delivery-address-input";
import {
  courierLabel,
  findServiceablePin,
  outsideDeliveryAreaCustomerMessage,
} from "./delivery-serviceability";
import { isCheckoutReleaseApproved } from "./catalog-policy";
import { isCustomerAuthEnabled } from "./customer-auth-policy";
import { isApprovedDeliveryCharge, orderTotals } from "./order-totals";

const checkoutInputSchema = z.object({
  requestId: z.string().uuid(),
  cartLines: z.array(z.object({
    variantId: z.string().uuid(),
    quantity: z.number().int().min(1).max(10),
    amountMinor: z.number().int().positive(),
  })).min(1).max(100),
  delivery: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("saved"),
      addressId: z.uuid(),
      /** The edit time of the address the shopper was shown. */
      updatedAt: z.iso.datetime(),
    }),
    z.object({
      kind: z.literal("new"),
      address: deliveryAddressInputSchema,
      saveAddress: z.boolean().default(false),
    }),
  ]),
});

type CheckoutInput = z.infer<typeof checkoutInputSchema>;

export type CheckoutCustomerIdentity = Readonly<{ userId: string; email: string }>;

type CheckoutResult = Readonly<{
  orderNumber: string;
  accountOrderPath: string;
  cashfreePaymentSessionId: string;
  cashfreeMode: "sandbox" | "production";
}>;

export class CheckoutCartChangedError extends Error {
  readonly code = "CART_CHANGED";

  constructor(message = "Your cart changed. Review the updated items before continuing to UPI.") {
    super(message);
    this.name = "CheckoutCartChangedError";
  }
}

const maximumOpenCheckouts = 3;

const shortageMessage =
  "We don't have enough left for everything in your cart. Lower a quantity or remove an item, then try again. You have not been charged.";

const shortageCodes: ReadonlySet<string> = new Set([
  "INSUFFICIENT_STOCK",
  "INSUFFICIENT_OIL",
  "INSUFFICIENT_SUPPLIES",
]);

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function createOrderNumber(): string {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `PA-${date}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

function orderPath(orderNumber: string): string {
  return `/account/orders/${encodeURIComponent(orderNumber)}`;
}

/**
 * The address this order ships to. A new one takes its state from the PIN
 * list. A saved one is read by id and owner, and only as the shopper last saw
 * it: an edit in another tab must be reviewed.
 */
async function resolveDeliveryAddress(
  userId: string,
  delivery: CheckoutInput["delivery"],
): Promise<DeliveryAddress> {
  if (delivery.kind === "new") {
    const pin = await findServiceablePin(db, delivery.address.postalCode);
    if (!pin) throw new CheckoutUserError("PIN_NOT_SERVICEABLE", outsideDeliveryAreaCustomerMessage);
    return { ...delivery.address, stateCode: pin.stateCode };
  }
  const saved = await getCustomerAddress(userId, delivery.addressId);
  if (!saved || saved.updatedAt !== delivery.updatedAt) {
    throw new CheckoutUserError("ADDRESS_UNAVAILABLE", addressUnavailableMessage);
  }
  return {
    addressType: saved.addressType,
    recipientName: saved.recipientName,
    phone: saved.phone,
    alternatePhone: saved.alternatePhone,
    addressLine1: saved.addressLine1,
    addressLine2: saved.addressLine2,
    landmark: saved.landmark,
    city: saved.city,
    stateCode: saved.stateCode,
    postalCode: saved.postalCode,
  };
}

function payloadDigest(
  input: CheckoutInput,
  address: DeliveryAddress,
  identity: CheckoutCustomerIdentity,
  cartToken: string,
): string {
  const canonicalCartLines = [...input.cartLines]
    .sort((left, right) => left.variantId.localeCompare(right.variantId));
  return digest(JSON.stringify({
    cart: digest(cartToken),
    userId: identity.userId,
    email: identity.email.trim().toLowerCase(),
    requestId: input.requestId,
    cartLines: canonicalCartLines,
    delivery: input.delivery,
    address,
  }));
}

async function replayCheckout(
  requestId: string,
  expectedDigest: string,
  userId: string,
): Promise<CheckoutResult | null> {
  const [existing] = await db
    .select({
      payloadDigest: checkoutSessions.payloadDigest,
      customerUserId: commerceOrders.customerUserId,
      orderNumber: commerceOrders.orderNumber,
      orderStatus: commerceOrders.status,
      providerSessionId: paymentAttempts.providerSessionId,
      paymentStatus: paymentAttempts.status,
      providerOrderExpiresAt: paymentAttempts.providerOrderExpiresAt,
    })
    .from(checkoutSessions)
    .innerJoin(commerceOrders, eq(commerceOrders.checkoutSessionId, checkoutSessions.id))
    .innerJoin(paymentAttempts, eq(paymentAttempts.orderId, commerceOrders.id))
    .where(eq(checkoutSessions.requestId, requestId))
    .limit(1);
  if (!existing) return null;
  const providerSessionId = replayablePaymentSession({
    sameCustomer: existing.customerUserId === userId,
    sameDetails: existing.payloadDigest === expectedDigest,
    orderStatus: existing.orderStatus,
    paymentStatus: existing.paymentStatus,
    providerSessionId: existing.providerSessionId,
    providerOrderExpiresAt: existing.providerOrderExpiresAt,
  });
  return {
    orderNumber: existing.orderNumber,
    accountOrderPath: orderPath(existing.orderNumber),
    cashfreePaymentSessionId: providerSessionId,
    cashfreeMode: process.env.CASHFREE_ENV === "production" ? "production" : "sandbox",
  };
}

export async function placeCheckoutOrder(
  rawInput: unknown,
  cartToken: string,
  identity: CheckoutCustomerIdentity,
): Promise<CheckoutResult> {
  const input = checkoutInputSchema.parse(rawInput);
  const customer = {
    userId: identity.userId,
    email: z.string().email().max(320).parse(identity.email).toLowerCase(),
  };
  if (!isCustomerAuthEnabled()) {
    throw new Error("Customer authentication is not available yet");
  }
  if (!isCheckoutReleaseApproved()) {
    throw new Error("Online checkout is not available yet");
  }
  if (Number(process.env.CASHFREE_PAYMENT_TTL_MINUTES) !== 20) {
    throw new Error("Cashfree payment TTL must be configured to 20 minutes");
  }
  const address = await resolveDeliveryAddress(customer.userId, input.delivery);
  const requestPayloadDigest = payloadDigest(input, address, customer, cartToken);
  const replay = await replayCheckout(input.requestId, requestPayloadDigest, customer.userId);
  if (replay) return replay;

  const [settings] = await db.select().from(commerceSettings)
    .where(eq(commerceSettings.id, "primary")).limit(1);
  if (
    !settings?.checkoutEnabled || settings.flatShippingAmountMinor == null ||
    !settings.taxTreatment || !settings.supportChannel ||
    !settings.taxPolicyApproved || !settings.taxApprovalReference ||
    !settings.catalogLegalApproved || !settings.legalApprovalReference ||
    !settings.supportOperationsApproved ||
    !settings.shippingPolicyApproved || !settings.returnsPolicyApproved ||
    !settings.cancellationPolicyApproved
  ) {
    throw new Error("Checkout policy settings are incomplete");
  }
  if (!isCheckoutTaxTreatment(settings.taxTreatment)) {
    throw new Error("Checkout tax treatment is not a supported approved code");
  }
  if (!isApprovedDeliveryCharge(settings)) {
    throw new Error("Checkout shipping policy does not match the approved launch policy");
  }
  const deliveryCharge = {
    flatShippingAmountMinor: settings.flatShippingAmountMinor,
    freeShippingThresholdMinor: settings.freeShippingThresholdMinor,
  };

  const [cart] = await db.select({ id: commerceCarts.id, status: commerceCarts.status })
    .from(commerceCarts).where(eq(commerceCarts.tokenDigest, digest(cartToken))).limit(1);
  if (!cart) throw new Error("Cart is unavailable");
  if (cart.status !== "active") {
    throw new CheckoutUserError("CHECKOUT_IN_PROGRESS", checkoutInProgressMessage);
  }

  const checkoutToken = randomBytes(32).toString("base64url");
  const legacyAccessToken = randomBytes(32).toString("base64url");
  // Cashfree expires the order after 16 minutes and lets a payment started
  // before that finish within the dashboard's 20, so the hold outlasts both.
  const checkoutStartedAt = Date.now();
  const providerOrderExpiresAt = new Date(checkoutStartedAt + cashfreeOrderExpiryMilliseconds);
  const finalizationDeadlineAt = new Date(checkoutStartedAt + 40 * 60 * 1_000);
  const createdOrderNumber = createOrderNumber();
  const shippingAddress = {
    recipientName: address.recipientName,
    phone: address.phone,
    alternatePhone: address.alternatePhone,
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2,
    landmark: address.landmark,
    city: address.city,
    state: indianStateNames[address.stateCode],
    stateCode: address.stateCode,
    postalCode: address.postalCode,
    country: "IN" as const,
    taxTreatment: settings.taxTreatment,
  };

  const created = await db.transaction(async (transaction) => {
    // Each open checkout holds bottles for 40 minutes, so one account may hold only a few.
    await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`checkout-user:${customer.userId}`}))`);
    await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.requestId}))`);
    const [existingRequest] = await transaction.select({ payloadDigest: checkoutSessions.payloadDigest })
      .from(checkoutSessions).where(eq(checkoutSessions.requestId, input.requestId)).limit(1);
    if (existingRequest) {
      // A concurrent first submit with this request id has just committed.
      throw new CheckoutUserError(
        "CHECKOUT_IN_PROGRESS",
        existingRequest.payloadDigest === requestPayloadDigest
          ? checkoutPreparingMessage
          : earlierDetailsOpenMessage,
      );
    }
    const openCheckouts = await transaction.select({ id: checkoutSessions.id }).from(checkoutSessions)
      .innerJoin(commerceOrders, eq(commerceOrders.checkoutSessionId, checkoutSessions.id))
      .where(and(
        eq(commerceOrders.customerUserId, customer.userId),
        inArray(checkoutSessions.status, ["open", "payment_pending"]),
      ))
      .limit(maximumOpenCheckouts);
    if (openCheckouts.length === maximumOpenCheckouts) {
      throw new CheckoutUserError("CHECKOUT_IN_PROGRESS", tooManyOpenCheckoutsMessage);
    }
    const [lockedCart] = await transaction
      .select({ status: commerceCarts.status }).from(commerceCarts)
      .where(eq(commerceCarts.id, cart.id)).for("update").limit(1);
    if (lockedCart?.status !== "active") {
      throw new CheckoutUserError("CHECKOUT_IN_PROGRESS", checkoutInProgressMessage);
    }

    // COM-ADR-042: an active PIN with a courier, and an address in the state
    // the list names for that PIN.
    const serviceability = await findServiceablePin(transaction, address.postalCode);
    if (!serviceability || address.stateCode !== serviceability.stateCode) {
      throw new CheckoutUserError("PIN_NOT_SERVICEABLE", outsideDeliveryAreaCustomerMessage);
    }

    const storedLines = await transaction
      .select({
        variantId: commerceCartItems.variantId,
        quantity: commerceCartItems.quantity,
      })
      .from(commerceCartItems)
      .where(eq(commerceCartItems.cartId, cart.id));
    if (storedLines.length === 0) throw new Error("Cart has no products");

    const lines = await transaction.select({
      variantId: productVariants.id,
      productName: productPublications.publicName,
      sku: productVariants.sku,
      sizeMl: productVariants.sizeMl,
      quantity: commerceCartItems.quantity,
      amountMinor: variantPrices.amountMinor,
    }).from(commerceCartItems)
      .innerJoin(productVariants, eq(productVariants.id, commerceCartItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(productPublications, eq(productPublications.productId, products.id))
      .innerJoin(variantPrices, eq(variantPrices.variantId, productVariants.id))
      .innerJoin(productMedia, and(
        eq(productMedia.productId, products.id),
        eq(productMedia.kind, "pack"),
        eq(productMedia.position, 0),
      ))
      .where(and(
        eq(commerceCartItems.cartId, cart.id), eq(products.status, "active"),
        eq(productVariants.status, "active"), eq(productPublications.status, "published"),
        eq(variantPrices.active, true), eq(variantPrices.currency, "INR"),
        sql`${productPublications.publicName} IS NOT NULL`,
        sql`${productPublications.publicSlug} IS NOT NULL`,
        sql`${productPublications.legalApprovedAt} IS NOT NULL`,
        sql`${productPublications.legalApprovalReference} IS NOT NULL`,
        sql`${productPublications.contentApprovedAt} IS NOT NULL`,
        sql`${productPublications.contentApprovalReference} IS NOT NULL`,
        sql`${productPublications.mediaApprovedAt} IS NOT NULL`,
        sql`${productPublications.mediaApprovalReference} IS NOT NULL`,
        sql`${productMedia.approvedAt} IS NOT NULL`,
        sql`${productMedia.approvalReference} IS NOT NULL`,
        sql`${variantPrices.approvedAt} IS NOT NULL`,
        sql`${variantPrices.approvalReference} IS NOT NULL`,
        sql`${variantPrices.amountMinor} > 0`,
        sql`${availableToOrder(productVariants.id)} >= ${commerceCartItems.quantity}`,
      ));
    const cartComparison = compareCheckoutCartSet(
      storedLines.map((line) => line.variantId),
      lines.map((line) => line.variantId),
    );
    const presentedCartChanged = checkoutCartSnapshotChanged(
      input.cartLines,
      lines.map((line) => ({
        variantId: line.variantId,
        quantity: line.quantity,
        amountMinor: line.amountMinor,
      })),
    );
    if (cartComparison.changed || presentedCartChanged) {
      const removedVariantIds = cartComparison.removedVariantIds;
      if (removedVariantIds.length > 0) {
        await transaction.delete(commerceCartItems).where(and(
          eq(commerceCartItems.cartId, cart.id),
          inArray(commerceCartItems.variantId, removedVariantIds),
        ));
      }
      return { cartChanged: true as const };
    }

    const { subtotalAmountMinor, shippingAmountMinor, totalAmountMinor } = orderTotals(
      lines.reduce((sum, line) => sum + line.amountMinor * line.quantity, 0),
      deliveryCharge,
    );
    if (totalAmountMinor <= 0) throw new Error("Order total must be positive");

    const availableCouriers = [courierLabel(serviceability.courier)];
    const approvedShippingAddress = {
      ...shippingAddress,
      availableCouriers,
      deliveryEstimateBusinessDays: {
        minimum: serviceability.deliveryMinBusinessDays,
        maximum: serviceability.deliveryMaxBusinessDays,
      },
    };

    // The website may set only these columns of the four tables below; the rest
    // start at their database defaults (see the storefront runtime grants).
    const [checkout] = (await transaction.execute<{ id: string }>(sql`${insertNamedColumns(checkoutSessions, [{
      cartId: cart.id,
      tokenDigest: digest(checkoutToken),
      requestId: input.requestId,
      payloadDigest: requestPayloadDigest,
      pricingVersion: 1,
      email: customer.email,
      shippingAddress: approvedShippingAddress,
      expiresAt: finalizationDeadlineAt,
    }])} RETURNING id`)).rows;
    if (!checkout) throw new Error("Checkout session could not be created");

    const [order] = (await transaction.execute<{ id: string }>(sql`${insertNamedColumns(commerceOrders, [{
      orderNumber: createdOrderNumber,
      accessTokenDigest: digest(legacyAccessToken),
      checkoutSessionId: checkout.id,
      customerUserId: customer.userId,
      guestEmail: customer.email,
      subtotalAmountMinor,
      shippingAmountMinor,
      taxAmountMinor: 0,
      discountAmountMinor: 0,
      totalAmountMinor,
      shippingAddressSnapshot: approvedShippingAddress,
    }])} RETURNING id`)).rows;
    if (!order) throw new Error("Order could not be created");

    await transaction.execute(insertNamedColumns(commerceOrderItems, lines.map((line) => ({
      orderId: order.id,
      variantId: line.variantId,
      productNameSnapshot: line.productName ?? "Approved product",
      skuSnapshot: line.sku,
      sizeMlSnapshot: line.sizeMl,
      unitPriceAmountMinor: line.amountMinor,
      quantity: line.quantity,
      lineTotalAmountMinor: line.amountMinor * line.quantity,
    }))));
    await transaction.insert(commerceOrderEvents).values({
      orderId: order.id,
      eventType: "order_placed",
      toStatus: "pending",
      idempotencyKey: `order-placed:${order.id}`,
    });
    const [attempt] = (await transaction.execute<{ id: string }>(sql`${insertNamedColumns(paymentAttempts, [{
      orderId: order.id,
      provider: "cashfree",
      idempotencyKey: input.requestId,
      amountMinor: totalAmountMinor,
      providerOrderExpiresAt,
      finalizationDeadlineAt,
    }])} RETURNING id`)).rows;
    if (!attempt) throw new Error("Payment attempt could not be created");

    if (input.delivery.kind === "new" && input.delivery.saveAddress) {
      await saveCheckoutAddress(transaction, customer.userId, address);
    }
    await transaction.update(commerceCarts)
      .set({ customerUserId: customer.userId, status: "converted", updatedAt: new Date() })
      .where(eq(commerceCarts.id, cart.id));
    return {
      cartChanged: false as const,
      checkoutId: checkout.id,
      orderId: order.id,
      attemptId: attempt.id,
      lines,
      totalAmountMinor,
    };
  });
  if (created.cartChanged) throw new CheckoutCartChangedError();

  const { lines, totalAmountMinor } = created;
  let providerOrderMayExist = false;

  try {
    await reserveCheckoutStock({
      checkoutSessionId: created.checkoutId,
      items: lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity })),
      expiresAt: finalizationDeadlineAt,
    });
    const storefrontUrl = new URL(process.env.STOREFRONT_URL ?? "https://perfumeaura.com");
    // Set this before the network request. A transport failure can occur after
    // Cashfree accepted the idempotent order, so the catch path must treat the
    // provider intent as live until Cashfree itself confirms it is terminal.
    providerOrderMayExist = true;
    const providerOrder = await createCashfreeOrder({
      orderId: createdOrderNumber,
      amountMinor: totalAmountMinor,
      idempotencyKey: input.requestId,
      customer: {
        id: `account${digest(customer.userId).slice(0, 24)}`,
        name: address.recipientName,
        email: customer.email,
        phone: address.phone,
      },
      returnUrl: new URL(`${orderPath(createdOrderNumber)}?payment=return`, storefrontUrl).toString(),
      notifyUrl: new URL("/api/payments/cashfree/webhook", storefrontUrl).toString(),
    });
    if (!providerOrder.order_id || !providerOrder.payment_session_id) {
      throw new Error("Cashfree did not return a complete payment session");
    }
    await bindCreatedCashfreePaymentAttempt({
      paymentAttemptId: created.attemptId,
      providerOrderId: providerOrder.order_id,
      providerSessionId: providerOrder.payment_session_id,
      boundAt: new Date(),
    });
    return {
      orderNumber: createdOrderNumber,
      accountOrderPath: orderPath(createdOrderNumber),
      cashfreePaymentSessionId: providerOrder.payment_session_id,
      cashfreeMode: process.env.CASHFREE_ENV === "production" ? "production" : "sandbox",
    };
  } catch (error) {
    let terminalProviderFailure = !providerOrderMayExist;
    if (providerOrderMayExist) {
      try {
        const recovery = await recoverCashfreePaymentBinding({
          paymentAttemptId: created.attemptId,
          createdOrderNumber,
          expectedAmountMinor: totalAmountMinor,
          boundAt: new Date(),
        });
        terminalProviderFailure =
          recovery.kind === "terminal" || recovery.kind === "absent";
        if (recovery.kind === "bound") {
          return {
            orderNumber: createdOrderNumber,
            accountOrderPath: orderPath(createdOrderNumber),
            cashfreePaymentSessionId: recovery.providerSessionId,
            cashfreeMode: process.env.CASHFREE_ENV === "production" ? "production" : "sandbox",
          };
        }
        if (recovery.kind === "pending") {
          console.warn("[checkout] retained uncertain Cashfree intent for reconciliation", {
            orderNumber: createdOrderNumber,
            providerStatus: recovery.providerStatus,
          });
        }
      } catch (providerLookupError) {
        // A provider timeout is not evidence of failure. Keep the exact stock
        // and oil holds until a verified terminal status or the expiry job can
        // safely release them.
        console.warn("[checkout] unable to verify Cashfree intent for cancellation", {
          orderNumber: createdOrderNumber,
          name: providerLookupError instanceof Error ? providerLookupError.name : "UnknownError",
        });
      }
    }

    if (terminalProviderFailure) {
      try {
        await cancelCashfreePaymentAttempt({
          paymentAttemptId: created.attemptId,
          reason: "payment_failed",
          cancelledAt: new Date(),
        });
      } catch (cancellationError) {
        // Do not hide the checkout/provider failure, but make the operational
        // cleanup failure visible for reconciliation. The finalizer routine is
        // atomic and idempotent, so a maintenance retry can safely recover it.
        console.error("[checkout] Cashfree cancellation cleanup failed", {
          name: cancellationError instanceof Error ? cancellationError.name : "UnknownError",
        });
      }
    }
    // Lines that fit alone can need the same last bottles or materials, and
    // another order can take them first. Nothing was charged and the cart is
    // open again.
    if (error instanceof DomainError && shortageCodes.has(error.code)) {
      throw new CheckoutCartChangedError(shortageMessage);
    }
    throw error;
  }
}
