import { Alert, AlertDescription } from "@perfume-aura/ui/components/alert";
import { Button } from "@perfume-aura/ui/components/button";
import type { UnavailableCartLine } from "@/lib/cart-store";

function reasonText({ reason, quantity }: UnavailableCartLine): string {
  if (reason === "fewer_left") return `We have fewer than the ${quantity} you chose. Remove it, then add fewer.`;
  return reason === "sold_out" ? "Sold out." : "No longer sold.";
}

/** Items saved in the cart that cannot be bought now, so none disappears without a word. */
export function CartUnavailable({
  lines = [],
  loading,
  onRemove,
}: Readonly<{
  lines?: readonly UnavailableCartLine[];
  loading: boolean;
  onRemove: (variantId: string) => void;
}>) {
  if (!lines.length) return null;
  return (
    <Alert className="mb-4">
      <AlertDescription className="text-foreground">
        <p className="font-semibold">Not in your total</p>
        <ul className="mt-2 divide-y divide-border">
          {lines.map((line) => {
            const name = `${line.productName}, ${line.sizeMl} ml`;
            return (
              <li key={line.variantId} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-words">
                  <strong className="font-medium">{name}</strong>
                  <span className="block text-muted-foreground">{reasonText(line)}</span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 shrink-0"
                  aria-label={`Remove ${name}`}
                  disabled={loading}
                  focusableWhenDisabled
                  onClick={() => onRemove(line.variantId)}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
