/**
 * Saves the checkout rules. Callers authorize first: the server action in
 * `commerce.ts` requires `commerce.release-gates.manage`. Not a "use server"
 * file, so nothing here is reachable from a browser directly.
 */
import { commerceSettings, eq, opsAuditEvents, runDomainTransaction } from "@perfume-aura/db";
import { randomUUID } from "node:crypto";
import { CommerceRefusal } from "./commerce-refusal";
import { readCheckoutReadiness } from "./commerce-checkout-gates";
import { safeAuditMetadata } from "./ops-audit";

/** What a form sends when nothing was saved yet. */
export const NO_SAVED_SETTINGS = "missing";

export type CommerceSettingsInput = Omit<
  typeof commerceSettings.$inferInsert,
  "id" | "currency" | "updatedBy" | "createdAt" | "updatedAt"
> & { checkoutEnabled: boolean };

/** Refuses a form filled from older rules, so it cannot undo a newer save. */
export async function saveCommerceSettings(
  input: CommerceSettingsInput,
  expectedUpdatedAt: string,
  actorUserId: string,
): Promise<{ checkoutEnabled: boolean }> {
  return runDomainTransaction(async (transaction) => {
    const [current] = await transaction
      .select({
        checkoutEnabled: commerceSettings.checkoutEnabled,
        updatedAt: commerceSettings.updatedAt,
      })
      .from(commerceSettings)
      .where(eq(commerceSettings.id, "primary"))
      .for("update")
      .limit(1);
    if ((current?.updatedAt.toISOString() ?? NO_SAVED_SETTINGS) !== expectedUpdatedAt) {
      throw new CommerceRefusal("These rules changed after the page loaded. Reload and try again.");
    }
    if (input.checkoutEnabled) {
      const ready = await readCheckoutReadiness(transaction);
      if (ready.perfumes < 1 || ready.pinCodes < 1) {
        throw new CommerceRefusal("Checkout needs one published perfume in stock and one Telangana PIN code you deliver to.", ["checkoutEnabled"]);
      }
    }
    const [updated] = await transaction
      .insert(commerceSettings)
      .values({ id: "primary", currency: "INR", ...input, updatedBy: actorUserId })
      .onConflictDoUpdate({
        target: commerceSettings.id,
        set: { ...input, updatedBy: actorUserId, updatedAt: new Date() },
      })
      .returning({ checkoutEnabled: commerceSettings.checkoutEnabled });
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.settings.updated",
      targetType: "commerce_settings",
      targetId: "primary",
      metadata: safeAuditMetadata({
        from_checkout_enabled: current?.checkoutEnabled ?? false,
        to_checkout_enabled: input.checkoutEnabled,
        tax_policy_approved: input.taxPolicyApproved,
        catalog_legal_approved: input.catalogLegalApproved,
        support_operations_approved: input.supportOperationsApproved,
        shipping_policy_approved: input.shippingPolicyApproved,
        returns_policy_approved: input.returnsPolicyApproved,
        cancellation_policy_approved: input.cancellationPolicyApproved,
      }),
    });
    return { checkoutEnabled: updated?.checkoutEnabled ?? false };
  });
}
