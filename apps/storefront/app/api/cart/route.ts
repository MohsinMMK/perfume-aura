import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  findStorefrontVariant,
  getStorefrontProducts,
  type StorefrontProduct,
} from "@/lib/catalog";
import {
  isOpsPricesEnabled,
  isPreviewCatalogEnabled,
  isPublicCatalogEnabled,
} from "@/lib/catalog-policy";
import {
  readPreviewCart,
  readReleaseLockedCart,
  removePreviewCartLine,
  setPreviewCartLine,
} from "@/lib/cart-store";
import type { CartSnapshot } from "@/lib/cart-store";
import { resolveCartMedia } from "@/lib/cart-media";
import { isTrustedStorefrontMutation } from "@/lib/customer-request-security";
import { readBoundedJson } from "@/lib/bounded-body";
import {
  claimInquiryRateLimit,
  inquiryRateLimitDigest,
  resolveInquiryRateLimitSecret,
  resolveTrustedInquiryIp,
} from "@/lib/inquiry-security";

const cartCookieName = "pa_storefront_cart";

const cartMutationSchema = z.object({
  variantId: z.string().min(1).max(120),
  quantity: z.number().int().min(0).max(10),
  // Optional so tabs loaded before this field existed keep working.
  cartRef: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
});

function resolveToken(request: NextRequest): Readonly<{
  token: string;
  created: boolean;
}> {
  const existing = request.cookies.get(cartCookieName)?.value;
  if (existing && /^[A-Za-z0-9_-]{43}$/.test(existing)) {
    return { token: existing, created: false };
  }

  return { token: newCartToken(), created: true };
}

function newCartToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * The successor of a retired cart token. It is derived, not random, so
 * concurrent requests carrying the same retired cookie land on one new cart;
 * it cannot be predicted without the secret old token.
 */
function successorCartToken(token: string): string {
  return createHash("sha256").update(`pa-cart-successor:${token}`).digest("base64url");
}

async function unsettledDurableCartToken(
  token: string,
  created: boolean,
): Promise<Readonly<{ token: string; created: boolean }>> {
  if (created) return { token, created };
  const { isDurableCartSettled } = await import("@/lib/durable-cart");
  // A paid order permanently retires its cart; move the shopper to its successor
  // (a stale tab may need to skip several already-paid successors).
  let current = token;
  for (let hop = 0; hop < 8; hop += 1) {
    if (!(await isDurableCartSettled(current))) {
      return current === token ? { token, created } : { token: current, created: true };
    }
    current = successorCartToken(current);
  }
  return { token: newCartToken(), created: true };
}

function previewCartAt(
  token: string,
  products: readonly StorefrontProduct[],
): CartSnapshot {
  if (!isOpsPricesEnabled()) return readPreviewCart(token);
  const prices = new Map(
    products.flatMap((product) =>
      product.variants.map((variant) => [variant.id, variant.price] as const),
    ),
  );
  return readPreviewCart(token, (variantId) => prices.get(variantId) ?? null);
}

function withCartCookie(
  response: NextResponse,
  token: string,
  created: boolean,
): NextResponse {
  if (created) {
    response.cookies.set(cartCookieName, token, {
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }

  return response;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const { token, created } = resolveToken(request);
  try {
    const previewCatalog = isPreviewCatalogEnabled();
    let cart: CartSnapshot;
    if (previewCatalog) {
      cart = previewCartAt(token, isOpsPricesEnabled() ? await getStorefrontProducts() : []);
    } else if (isPublicCatalogEnabled()) {
      const durable = await unsettledDurableCartToken(token, created);
      const { readDurableCart } = await import("@/lib/durable-cart");
      return withCartCookie(
        NextResponse.json(await readDurableCart(durable.token)),
        durable.token,
        durable.created,
      );
    } else {
      cart = readReleaseLockedCart();
    }
    return withCartCookie(NextResponse.json(cart), token, created);
  } catch (error) {
    console.error("[storefront cart] failed to read cart", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Cart is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isTrustedStorefrontMutation(request.headers)) {
    return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  const parsedBody = cartMutationSchema.safeParse(await readBoundedJson(request));
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid cart request." },
      { status: 400 },
    );
  }

  const { token, created } = resolveToken(request);
  try {
    const previewCatalog = isPreviewCatalogEnabled();
    if (!previewCatalog && !isPublicCatalogEnabled()) {
      return NextResponse.json(
        { error: "The collection is not available yet." },
        { status: 409 },
      );
    }

    if (!previewCatalog) {
      // Only where the contact form's address settings exist: a cart must work without them.
      const ip = process.env.STOREFRONT_INQUIRY_RATE_LIMIT_SECRET
        ? resolveTrustedInquiryIp(request.headers)
        : null;
      if (ip && !(await claimInquiryRateLimit({
        key: `cart:ip:${inquiryRateLimitDigest(ip, resolveInquiryRateLimitSecret())}`,
        limit: 120,
        windowMilliseconds: 60_000,
      }))) {
        return NextResponse.json({ error: "Too many cart changes. Wait a minute, then try again." }, { status: 429 });
      }
      const {
        DurableCartClosedError,
        DurableCartUnavailableError,
        durableCartReference,
        readDurableCart,
        setDurableCartLine,
      } = await import("@/lib/durable-cart");
      const refuse = async (
        durable: Readonly<{ token: string; created: boolean }>,
        code: "CART_RENEWED" | "CART_STALE" | "CART_CHECKOUT_OPEN" | "CART_ITEM_UNAVAILABLE",
        error: string,
      ): Promise<NextResponse> =>
        withCartCookie(
          NextResponse.json(
            { code, error, cart: await readDurableCart(durable.token) },
            { status: 409 },
          ),
          durable.token,
          durable.created,
        );
      const renewedMessage =
        "Your last order is complete, so this is a new cart. Add your items again.";

      const durable = await unsettledDurableCartToken(token, created);
      if (durable.token !== token) {
        // The requested quantity was counted from the paid cart; do not apply it
        // to the new one. Show the new cart and let the shopper retry.
        return refuse(durable, "CART_RENEWED", renewedMessage);
      }
      const countedFrom = parsedBody.data.cartRef;
      if (countedFrom && countedFrom !== durableCartReference(durable.token)) {
        // A tab counted this quantity from a cart this cookie no longer names.
        return refuse(
          durable,
          "CART_STALE",
          "Your cart changed in another tab. Check it, then try again.",
        );
      }
      try {
        const cart = await setDurableCartLine(
          durable.token,
          parsedBody.data.variantId,
          parsedBody.data.quantity,
        );
        return withCartCookie(NextResponse.json(cart), durable.token, durable.created);
      } catch (error: unknown) {
        if (error instanceof DurableCartUnavailableError) {
          return refuse(durable, "CART_ITEM_UNAVAILABLE", error.message);
        }
        if (!(error instanceof DurableCartClosedError)) throw error;
        // Checkout holds this cart. If its payment settled meanwhile, move on.
        const settled = await unsettledDurableCartToken(token, created);
        if (settled.token !== token) return refuse(settled, "CART_RENEWED", renewedMessage);
        return refuse(
          durable,
          "CART_CHECKOUT_OPEN",
          "A payment for this cart is open. Finish it from your account orders, or wait until the cart is released within an hour.",
        );
      }
    }

    const products = await getStorefrontProducts();
    if (parsedBody.data.quantity === 0) {
      // Removing an item must work even after its price is gone.
      removePreviewCartLine(token, parsedBody.data.variantId);
      return withCartCookie(NextResponse.json(previewCartAt(token, products)), token, created);
    }
    const resolved = await findStorefrontVariant(parsedBody.data.variantId, products);
    if (!resolved?.variant.price || !resolved.variant.purchasable) {
      return NextResponse.json(
        {
          error: "This item is not currently purchasable.",
          cart: previewCartAt(token, products),
        },
        { status: 409 },
      );
    }
    setPreviewCartLine(
      token,
      {
        variantId: resolved.variant.id,
        productSlug: resolved.product.slug,
        productName: resolved.product.name,
        ...resolveCartMedia(resolved.product, resolved.variant),
        sizeMl: resolved.variant.sizeMl,
        unitPrice: resolved.variant.price,
      },
      parsedBody.data.quantity,
    );
    return withCartCookie(NextResponse.json(previewCartAt(token, products)), token, created);
  } catch (error) {
    console.error("[storefront cart] failed to update cart", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Your cart could not be changed just now. Try again in a moment." },
      { status: 503 },
    );
  }
}
