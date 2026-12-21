import { randomUUID } from "node:crypto";
import { opsAuditEvents, type OpsAuditMetadata } from "./schema";
import type { DbTransaction } from "./transactions";

/**
 * The signed-in staff member behind a change. Null is only for scripts and
 * tests that run without a session; every Ops action passes its user.
 */
export type AuditActor = Readonly<{ actorUserId: string | null }>;

/**
 * Writes one audit row inside the transaction that makes the change, so a
 * change never commits without its record or the other way round.
 */
export async function recordOpsAuditInTransaction(
  tx: DbTransaction,
  input: AuditActor & Readonly<{
    action: string;
    targetType: string;
    targetId: string;
    metadata: OpsAuditMetadata;
  }>,
): Promise<void> {
  await tx.insert(opsAuditEvents).values({
    id: randomUUID(),
    actorUserId: input.actorUserId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    metadata: input.metadata,
  });
}

type VariantPrices = Readonly<{ costCents: number; retailCents: number }>;

/** Records a new or changed cost or retail price; unchanged prices write nothing. */
export async function recordVariantPricesInTransaction(
  tx: DbTransaction,
  input: AuditActor & Readonly<{
    variantId: string;
    productId: string;
    sku: string;
    from: VariantPrices | null;
    to: VariantPrices;
  }>,
): Promise<void> {
  if (
    input.from?.costCents === input.to.costCents &&
    input.from.retailCents === input.to.retailCents
  ) {
    return;
  }
  await recordOpsAuditInTransaction(tx, {
    actorUserId: input.actorUserId,
    action: input.from ? "catalog.variant.prices_updated" : "catalog.variant.prices_set",
    targetType: "product_variant",
    targetId: input.variantId,
    metadata: {
      product_id: input.productId,
      sku: input.sku,
      from_cost_paise: input.from?.costCents ?? null,
      to_cost_paise: input.to.costCents,
      from_retail_paise: input.from?.retailCents ?? null,
      to_retail_paise: input.to.retailCents,
    },
  });
}
