import { eq } from "drizzle-orm";
import { DomainError } from "./domain-errors";
import { recordOpsAuditInTransaction, type AuditActor } from "./ops-audit-log";
import { productVariants, variantPrices } from "./schema";
import type { DbTransaction } from "./transactions";

/** Largest value of the PostgreSQL integer columns that hold paise. */
const MAX_PRICE_PAISE = 2_147_483_647;
const OWNER_APPROVAL_REFERENCE = "Owner price saved in Ops";

type VariantMoney = Readonly<{ costCents: number; retailCents: number }>;

/**
 * The only writer of a size's price. It keeps `product_variants.retail_cents`
 * (shop sales, invoices, finance) and `variant_prices` (website) equal, and
 * audits the change. The storefront role may not read the first table's money,
 * so both columns stay.
 *
 * The owner's save is the approval. The caller has locked the product and then
 * the variant, saves the cost itself, and bumps the variant version.
 */
export async function writeVariantPriceInTransaction(
  tx: DbTransaction,
  input: AuditActor & Readonly<{
    variantId: string;
    productId: string;
    sku: string;
    /** The locked row's money before this change; null for a new variant. */
    from: VariantMoney | null;
    to: VariantMoney;
    /** Whether the website may sell the size. Omitted keeps the saved value. */
    active?: boolean;
  }>,
): Promise<void> {
  const { from, to } = input;
  if (
    !Number.isInteger(to.retailCents) ||
    to.retailCents < 0 ||
    to.retailCents > MAX_PRICE_PAISE
  ) {
    throw new DomainError("INVALID_INPUT", "Enter a price from ₹0 to ₹2,14,74,836");
  }

  const [saved] = await tx
    .select()
    .from(variantPrices)
    .where(eq(variantPrices.variantId, input.variantId))
    .for("update")
    .limit(1);
  const active = input.active ?? saved?.active ?? false;
  if (active && to.retailCents === 0) {
    throw new DomainError(
      "INVALID_INPUT",
      'A size on sale needs a price above ₹0. Set a price, or turn off "For sale on the website" in Website perfumes first',
    );
  }

  const now = new Date();
  const websitePriceChanged = saved?.amountMinor !== to.retailCents;
  const keepsApproval =
    !websitePriceChanged && saved?.approvedAt && saved.approvalReference?.trim();
  const approval =
    to.retailCents === 0
      ? { approvedAt: null, approvalReference: null }
      : keepsApproval
        ? { approvedAt: saved.approvedAt, approvalReference: saved.approvalReference }
        : { approvedAt: now, approvalReference: OWNER_APPROVAL_REFERENCE };
  const values = {
    currency: "INR",
    amountMinor: to.retailCents,
    active,
    ...approval,
    updatedAt: now,
  };

  await tx
    .update(productVariants)
    .set({ retailCents: to.retailCents, updatedAt: now })
    .where(eq(productVariants.id, input.variantId));
  await tx
    .insert(variantPrices)
    .values({ variantId: input.variantId, ...values })
    .onConflictDoUpdate({ target: variantPrices.variantId, set: values });

  // Set only for a row written before both columns shared this writer.
  const driftedWebsitePrice =
    from && saved && saved.amountMinor !== from.retailCents ? saved.amountMinor : null;
  const wasActive = saved?.active ?? false;
  if (
    from?.costCents === to.costCents &&
    from.retailCents === to.retailCents &&
    wasActive === active &&
    driftedWebsitePrice === null
  ) {
    return;
  }
  await recordOpsAuditInTransaction(tx, {
    actorUserId: input.actorUserId,
    action: from ? "catalog.variant.prices_updated" : "catalog.variant.prices_set",
    targetType: "product_variant",
    targetId: input.variantId,
    metadata: {
      product_id: input.productId,
      sku: input.sku,
      from_cost_paise: from?.costCents ?? null,
      to_cost_paise: to.costCents,
      from_retail_paise: from?.retailCents ?? null,
      to_retail_paise: to.retailCents,
      from_active: from ? wasActive : null,
      to_active: active,
      ...(driftedWebsitePrice === null ? {} : { from_website_paise: driftedWebsitePrice }),
    },
  });
}
