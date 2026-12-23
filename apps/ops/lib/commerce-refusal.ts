import { DomainError, InventoryError } from "@perfume-aura/db";
import { actionOk, type ActionResult } from "./action-result";

/**
 * A refusal staff can act on. Its message is safe to show in a form; any other
 * error stays generic.
 */
export class CommerceRefusal extends Error {
  constructor(
    message: string,
    readonly fields: readonly string[] = [],
    /** Short text shown beside each named field; the message is shown once. */
    readonly fieldMessage: string = message,
  ) {
    super(message);
    this.name = "CommerceRefusal";
  }
}

/**
 * Runs an authorized change for a server action: a refusal becomes a form
 * result with its field errors; any other error still throws.
 */
export async function runCommerceChange(change: () => Promise<unknown>): Promise<ActionResult> {
  const result = await runCommerceChangeFor(change);
  return result.ok ? actionOk() : result;
}

/** As `runCommerceChange`, and hands back what the change returned. */
export async function runCommerceChangeFor<T>(change: () => Promise<T>): Promise<{ ok: true; data: T } | Extract<ActionResult<never>, { ok: false }>> {
  try {
    return { ok: true, data: await change() };
  } catch (error) {
    // A restock refusal (more bottles than were sold) is readable as written;
    // ledger and retry errors are not for staff.
    if (error instanceof DomainError && !(error instanceof InventoryError) && error.code !== "DATABASE_RETRY_EXHAUSTED") {
      return { ok: false, error: /[.!?]$/.test(error.message) ? error.message : `${error.message}.` };
    }
    if (!(error instanceof CommerceRefusal)) throw error;
    const fieldErrors = error.fields.length > 0
      ? Object.fromEntries(error.fields.map((field) => [field, [error.fieldMessage]]))
      : undefined;
    return { ok: false, error: error.message, fieldErrors };
  }
}
