import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { findStorefrontVariant } from "@/lib/catalog";
import {
  isPreviewCatalogEnabled,
  isPublicCatalogEnabled,
} from "@/lib/catalog-policy";
import {
  readPreviewCart,
  readReleaseLockedCart,
  setPreviewCartLine,
} from "@/lib/cart-store";
import type { CartSnapshot } from "@/lib/cart-store";
import { resolveCartMedia } from "@/lib/cart-media";
import { isTrustedStorefrontMutation } from "@/lib/customer-request-security";

const cartCookieName = "pa_storefront_cart";

const cartMutationSchema = z.object({
  variantId: z.string().min(1).max(120),
  quantity: z.number().int().min(0).max(10),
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
      cart = readPreviewCart(token);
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
  const parsedBody = cartMutationSchema.safeParse(await request.json().catch(() => null));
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
      const durable = await unsettledDurableCartToken(token, created);
      if (durable.token !== token) {
        // The requested quantity was counted from the paid cart; do not apply it
        // to the new one. Show the new cart and let the shopper retry. A tab
        // that already holds the new cookie is not caught here (see Current state).
        const { readDurableCart } = await import("@/lib/durable-cart");
        return withCartCookie(
          NextResponse.json(
            {
              code: "CART_RENEWED",
              error: "Your last order is complete, so this is a new cart. Add your items again.",
              cart: await readDurableCart(durable.token),
            },
            { status: 409 },
          ),
          durable.token,
          durable.created,
        );
      }
      const { setDurableCartLine } = await import("@/lib/durable-cart");
      const cart = await setDurableCartLine(
        durable.token,
        parsedBody.data.variantId,
        parsedBody.data.quantity,
      );
      return withCartCookie(NextResponse.json(cart), durable.token, durable.created);
    }

    const resolved = await findStorefrontVariant(parsedBody.data.variantId);
    if (!resolved?.variant.price || !resolved.variant.purchasable) {
      return NextResponse.json(
        { error: "This item is not currently purchasable." },
        { status: 409 },
      );
    }
    const cart = setPreviewCartLine(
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
    return withCartCookie(NextResponse.json(cart), token, created);
  } catch (error) {
    console.error("[storefront cart] failed to update cart", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "This cart change could not be completed." }, { status: 409 });
  }
}
