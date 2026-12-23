export type Money = Readonly<{
  currency: "INR";
  amountMinor: number;
}>;

/** The lowest known price, for "From" labels; null when none is known. */
export function lowestPrice(prices: readonly (Money | null)[]): Money | null {
  return prices.reduce(
    (lowest, price) =>
      price && (!lowest || price.amountMinor < lowest.amountMinor) ? price : lowest,
    null,
  );
}

export function formatMoney(money: Money): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: money.currency,
    maximumFractionDigits: money.amountMinor % 100 === 0 ? 0 : 2,
  }).format(money.amountMinor / 100);
}
