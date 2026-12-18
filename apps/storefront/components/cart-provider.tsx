"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CartSnapshot } from "@/lib/cart-store";

type CartContextValue = Readonly<{
  cart: CartSnapshot | null;
  loading: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  refreshCart: () => Promise<void>;
  addItem: (variantId: string) => Promise<void>;
  setQuantity: (variantId: string, quantity: number) => Promise<void>;
}>;

const CartContext = createContext<CartContextValue | null>(null);

/** Set when the server refused a change and returned the cart it holds now. */
type CartRequestError = Error & { renewedCart?: CartSnapshot };

async function requestCart(
  method: "GET" | "POST",
  body?: Readonly<{ variantId: string; quantity: number; cartRef?: string }>,
  signal?: AbortSignal,
): Promise<CartSnapshot> {
  let response: Response;
  try {
    response = await fetch("/api/cart", {
      method,
      body: body ? JSON.stringify(body) : undefined,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      signal,
    });
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("Cart is temporarily unavailable. Please try again.", {
      cause: error,
    });
  }

  let payload: CartSnapshot & { error?: string; cart?: CartSnapshot };
  try {
    payload = (await response.json()) as CartSnapshot & { error?: string; cart?: CartSnapshot };
  } catch (error: unknown) {
    throw new Error("Cart returned an invalid response. Please try again.", {
      cause: error,
    });
  }
  if (!response.ok) {
    const failure: CartRequestError = new Error(payload.error ?? "Cart request failed");
    failure.renewedCart = payload.cart;
    throw failure;
  }
  return payload;
}

export function CartProvider({
  children,
  initialCart,
  loadRemoteCart,
}: Readonly<{
  children: ReactNode;
  initialCart: CartSnapshot | null;
  loadRemoteCart: boolean;
}>) {
  const [cart, setCart] = useState<CartSnapshot | null>(initialCart);
  // The cart this tab last showed: changes are counted from it.
  const shownCartRef = useRef<string | undefined>(initialCart?.cartRef);
  useEffect(() => {
    shownCartRef.current = cart?.cartRef;
  }, [cart]);
  const [loading, setLoading] = useState(loadRemoteCart);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const refreshCart = useCallback(async () => {
    setLoading(true);
    try {
      setCart(await requestCart("GET"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!loadRemoteCart) return;

    let active = true;
    const controller = new AbortController();
    requestCart("GET", undefined, controller.signal)
      .then((nextCart) => {
        if (active) setCart(nextCart);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          console.error("Unable to load storefront cart", error);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadRemoteCart]);

  const setQuantity = useCallback(async (variantId: string, quantity: number) => {
    setLoading(true);
    try {
      setCart(
        await requestCart("POST", { variantId, quantity, cartRef: shownCartRef.current }),
      );
    } catch (error: unknown) {
      const renewedCart = (error as CartRequestError).renewedCart;
      if (renewedCart) setCart(renewedCart);
      throw error;
    } finally {
      setLoading(false);
    }
  }, []);

  const addItem = useCallback(
    async (variantId: string) => {
      const currentQuantity =
        cart?.lines.find((line) => line.variantId === variantId)?.quantity ?? 0;
      await setQuantity(variantId, Math.min(currentQuantity + 1, 10));
      setDrawerOpen(true);
    },
    [cart, setQuantity],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      loading,
      drawerOpen,
      setDrawerOpen,
      refreshCart,
      addItem,
      setQuantity,
    }),
    [addItem, cart, drawerOpen, loading, refreshCart, setQuantity],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext);
  if (!value) {
    throw new Error("useCart must be used inside CartProvider");
  }
  return value;
}

/**
 * Quantity buttons fire and forget, so failures are kept here and announced.
 * An error belongs to the cart it was raised against: any later cart change
 * (from this control or elsewhere) retires it.
 */
export function useCartQuantityControl(): Readonly<{
  changeQuantity: (variantId: string, quantity: number) => void;
  quantityError: string | null;
}> {
  const { cart, setQuantity } = useCart();
  const [failure, setFailure] = useState<
    Readonly<{ cart: CartSnapshot | null; message: string }> | null
  >(null);
  const changeQuantity = useCallback(
    (variantId: string, quantity: number) => {
      setFailure(null);
      // setQuantity rejects only with errors from requestCart. A renewed cart
      // replaces the snapshot, so its notice is bound to the new one.
      setQuantity(variantId, quantity).catch((caught: CartRequestError) => {
        setFailure({ cart: caught.renewedCart ?? cart, message: caught.message });
      });
    },
    [cart, setQuantity],
  );
  return {
    changeQuantity,
    quantityError: failure && failure.cart === cart ? failure.message : null,
  };
}
