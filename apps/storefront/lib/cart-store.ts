import type { Money } from "./money";

export type CartImageTone = "inspired" | "signature";

export type CartLine = Readonly<{
  variantId: string;
  productSlug: string;
  productName: string;
  image: string;
  imageTone?: CartImageTone;
  sizeMl: number;
  quantity: number;
  unitPrice: Money;
}>;

/** An item saved in the cart that cannot be bought now. It never says how many are left. */
export type UnavailableCartLine = Readonly<{
  variantId: string;
  productName: string;
  sizeMl: number;
  quantity: number;
  reason: "sold_out" | "fewer_left" | "not_sold";
}>;

export type CartSnapshot = Readonly<{
  /** Durable carts only: see durableCartReference. */
  cartRef?: string;
  lines: readonly CartLine[];
  /** Durable carts only. */
  unavailable?: readonly UnavailableCartLine[];
  subtotal: Money;
  quantity: number;
  checkoutEnabled: boolean;
  checkoutBlockReason: string;
}>;

const checkoutReleaseBlockReason =
  "Online checkout is not available yet.";

type MutableCart = {
  lines: Map<string, CartLine>;
};

const globalCartStore = globalThis as typeof globalThis & {
  perfumeAuraPreviewCarts?: Map<string, MutableCart>;
};

const previewCarts =
  globalCartStore.perfumeAuraPreviewCarts ?? new Map<string, MutableCart>();

if (process.env.NODE_ENV !== "production") {
  globalCartStore.perfumeAuraPreviewCarts = previewCarts;
}

function mutableCart(token: string): MutableCart {
  const existing = previewCarts.get(token);
  if (existing) return existing;

  const created = { lines: new Map<string, CartLine>() };
  previewCarts.set(token, created);
  return created;
}

/**
 * `currentPrice` replaces the price saved when a line was added. A line with no
 * current price is left out, but kept in case its price comes back.
 */
export function readPreviewCart(
  token: string,
  currentPrice?: (variantId: string) => Money | null,
): CartSnapshot {
  const saved = [...mutableCart(token).lines.values()];
  const lines = currentPrice
    ? saved.flatMap((line) => {
        const unitPrice = currentPrice(line.variantId);
        return unitPrice ? [{ ...line, unitPrice }] : [];
      })
    : saved;
  return {
    lines,
    subtotal: {
      currency: "INR",
      amountMinor: lines.reduce(
        (total, line) => total + line.unitPrice.amountMinor * line.quantity,
        0,
      ),
    },
    quantity: lines.reduce((total, line) => total + line.quantity, 0),
    checkoutEnabled: false,
    checkoutBlockReason: checkoutReleaseBlockReason,
  };
}

export function readReleaseLockedCart(): CartSnapshot {
  return {
    lines: [],
    subtotal: { currency: "INR", amountMinor: 0 },
    quantity: 0,
    checkoutEnabled: false,
    checkoutBlockReason: checkoutReleaseBlockReason,
  };
}

export function removePreviewCartLine(token: string, variantId: string): void {
  mutableCart(token).lines.delete(variantId);
}

export function setPreviewCartLine(
  token: string,
  line: Omit<CartLine, "quantity">,
  quantity: number,
): CartSnapshot {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 10) {
    throw new Error("Quantity must be an integer from 0 to 10");
  }

  const cart = mutableCart(token);
  if (quantity === 0) {
    cart.lines.delete(line.variantId);
  } else {
    cart.lines.set(line.variantId, { ...line, quantity });
  }

  return readPreviewCart(token);
}
