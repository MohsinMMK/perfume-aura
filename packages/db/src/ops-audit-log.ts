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
