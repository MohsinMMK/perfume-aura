import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, MinusSignIcon } from "@hugeicons/core-free-icons";
import { Button } from "@perfume-aura/ui/components/button";
import type { CartLine } from "@/lib/cart-store";

/** Decrease, quantity, increase: the same control in the cart and its drawer. */
export function CartQuantity({
  line,
  loading,
  onChange,
}: Readonly<{
  line: CartLine;
  loading: boolean;
  onChange: (variantId: string, quantity: number) => void;
}>) {
  return (
    <div className="grid w-fit grid-cols-[2.75rem_2.5rem_2.75rem] items-center rounded-3xl border border-input">
      <Button type="button" variant="ghost" size="icon-lg" aria-label={`Decrease ${line.productName} quantity`} disabled={loading} focusableWhenDisabled onClick={() => onChange(line.variantId, line.quantity - 1)}>
        <HugeiconsIcon icon={MinusSignIcon} strokeWidth={1.8} />
      </Button>
      <output className="text-center tabular-nums" aria-live="polite">{line.quantity}</output>
      <Button type="button" variant="ghost" size="icon-lg" aria-label={`Increase ${line.productName} quantity`} disabled={loading || line.quantity >= 10} focusableWhenDisabled onClick={() => onChange(line.variantId, line.quantity + 1)}>
        <HugeiconsIcon icon={Add01Icon} strokeWidth={1.8} />
      </Button>
    </div>
  );
}
