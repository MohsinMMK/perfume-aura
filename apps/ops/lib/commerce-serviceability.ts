/**
 * Serviceability write and read path for Ops (COM-ADR-035). Callers authorize
 * first: the exported server actions in `commerce.ts` require
 * `commerce.release-gates.manage`, validate the form, then call these with the
 * signed-in actor. Not a "use server" file, so nothing here is reachable from
 * a browser directly.
 */
import { randomUUID } from "node:crypto";
import {
  and,
  count,
  db,
  deliverableStateCodes,
  eq,
  inArray,
  like,
  opsAuditEvents,
  shippingServiceability,
  sql,
  validateServiceabilityRow,
  type ServiceabilityRow,
} from "@perfume-aura/db";
import { z } from "zod";
import { safeAuditMetadata } from "./ops-audit";
import { pageOffset } from "./pagination";

const SERVICEABILITY_TARGET = "shipping_postal_code";
const UPSERT_CHUNK = 500;
export const SERVICEABILITY_LIST_LIMIT = 50;

export const STALE_SERVICEABILITY_MESSAGE =
  "This PIN code changed after the page loaded. Reload and try again.";

/** A refusal staff can act on; its message is safe to show in the form. */
export class ServiceabilityUpdateError extends Error {
  constructor(message: string, readonly fieldErrors?: Record<string, string[]>) {
    super(message);
    this.name = "ServiceabilityUpdateError";
  }
}

export const shippingServiceabilityFormSchema = z.object({
  postalCode: z.string().max(16),
  expectedUpdatedAt: z.union([z.literal("missing"), z.string().datetime({ offset: true })]),
  stateCode: z.string().max(32),
  district: z.string().max(240),
  courier: z.string().max(32),
  deliveryMinBusinessDays: z.string().max(4),
  deliveryMaxBusinessDays: z.string().max(4),
  active: z.boolean(),
});

export type ShippingServiceabilityFormInput = z.infer<typeof shippingServiceabilityFormSchema>;

export function readShippingServiceabilityForm(formData: FormData) {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    postalCode: text("postalCode"),
    expectedUpdatedAt: formData.get("expectedUpdatedAt") ?? "missing",
    stateCode: text("stateCode"),
    district: text("district"),
    courier: text("courier"),
    deliveryMinBusinessDays: text("deliveryMinBusinessDays"),
    deliveryMaxBusinessDays: text("deliveryMaxBusinessDays"),
    active: formData.get("active") === "on",
  };
}

/** Field names in the form for each problem the shared validator reports. */
function fieldErrorsFor(errors: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const message of errors) {
    const field = message.startsWith("PIN code") ? "postalCode"
      : message.startsWith("Only Telangana") ? "stateCode"
        : message.startsWith("District") ? "district"
          : message.startsWith("Courier") ? "courier"
            : "deliveryMinBusinessDays";
    (out[field] ??= []).push(message);
  }
  return out;
}

/**
 * Saves one PIN from the single-PIN form. Refuses a save made from an older
 * render, and any PIN the shared validator refuses (outside Telangana, unknown
 * courier, bad day range). Writes the audit row in the same transaction.
 */
export async function applyServiceabilityUpdate(
  input: ShippingServiceabilityFormInput,
  actorUserId: string,
): Promise<void> {
  const checked = validateServiceabilityRow({
    postalCode: input.postalCode,
    state: input.stateCode,
    district: input.district,
    courier: input.courier,
    minDays: input.deliveryMinBusinessDays,
    maxDays: input.deliveryMaxBusinessDays,
  });
  if (!checked.ok) {
    throw new ServiceabilityUpdateError("The PIN code was not saved.", fieldErrorsFor(checked.errors));
  }
  const pin = checked.row;
  await db.transaction(async (transaction) => {
    const [current] = await transaction.select({
      updatedAt: shippingServiceability.updatedAt,
      active: shippingServiceability.active,
    }).from(shippingServiceability)
      .where(eq(shippingServiceability.postalCode, pin.postalCode))
      .for("update").limit(1);
    if (
      (current && input.expectedUpdatedAt !== current.updatedAt.toISOString()) ||
      (!current && input.expectedUpdatedAt !== "missing")
    ) {
      throw new ServiceabilityUpdateError(STALE_SERVICEABILITY_MESSAGE);
    }
    const now = new Date();
    const values = {
      stateCode: pin.stateCode,
      district: pin.district,
      courier: pin.courier,
      deliveryMinBusinessDays: pin.deliveryMinBusinessDays,
      deliveryMaxBusinessDays: pin.deliveryMaxBusinessDays,
      active: input.active,
      updatedBy: actorUserId,
      updatedAt: now,
    };
    await transaction.insert(shippingServiceability)
      .values({ postalCode: pin.postalCode, ...values })
      .onConflictDoUpdate({ target: shippingServiceability.postalCode, set: values });
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.shipping.serviceability_updated",
      targetType: SERVICEABILITY_TARGET,
      targetId: pin.postalCode,
      metadata: safeAuditMetadata({
        from_active: current?.active ?? false,
        to_active: input.active,
        state: pin.stateCode,
        courier: pin.courier,
        min_business_days: pin.deliveryMinBusinessDays,
        max_business_days: pin.deliveryMaxBusinessDays,
      }),
    });
  });
}

export type ServiceabilityImportCounts = Readonly<{ inserted: number; updated: number }>;

/** How many of these PINs are new and how many replace a saved row. */
export async function countServiceabilityImport(rows: readonly ServiceabilityRow[]): Promise<ServiceabilityImportCounts> {
  let updated = 0;
  for (let start = 0; start < rows.length; start += UPSERT_CHUNK) {
    const postalCodes = rows.slice(start, start + UPSERT_CHUNK).map((row) => row.postalCode);
    const [existing] = await db.select({ total: count() }).from(shippingServiceability)
      .where(inArray(shippingServiceability.postalCode, postalCodes));
    updated += Number(existing?.total ?? 0);
  }
  return { inserted: rows.length - updated, updated };
}

/**
 * Upserts a validated import in one transaction: every row becomes an active
 * PIN with its own courier and day range. PINs missing from the file are left
 * as they are. One audit row records the counts and the file's digest.
 */
export async function applyServiceabilityImport(
  rows: readonly ServiceabilityRow[],
  importDigest: string,
  actorUserId: string,
): Promise<ServiceabilityImportCounts> {
  if (rows.length === 0) throw new ServiceabilityUpdateError("The import has no PIN codes.");
  return db.transaction(async (transaction) => {
    let updated = 0;
    const now = new Date();
    for (let start = 0; start < rows.length; start += UPSERT_CHUNK) {
      const chunk = rows.slice(start, start + UPSERT_CHUNK);
      const [existing] = await transaction.select({ total: count() }).from(shippingServiceability)
        .where(inArray(shippingServiceability.postalCode, chunk.map((row) => row.postalCode)));
      updated += Number(existing?.total ?? 0);
      await transaction.insert(shippingServiceability).values(chunk.map((row) => ({
        postalCode: row.postalCode,
        stateCode: row.stateCode,
        district: row.district,
        courier: row.courier,
        deliveryMinBusinessDays: row.deliveryMinBusinessDays,
        deliveryMaxBusinessDays: row.deliveryMaxBusinessDays,
        active: true,
        updatedBy: actorUserId,
        updatedAt: now,
      }))).onConflictDoUpdate({
        target: shippingServiceability.postalCode,
        set: {
          stateCode: sql`excluded.state_code`,
          district: sql`excluded.district`,
          courier: sql`excluded.courier`,
          deliveryMinBusinessDays: sql`excluded.delivery_min_business_days`,
          deliveryMaxBusinessDays: sql`excluded.delivery_max_business_days`,
          active: true,
          updatedBy: actorUserId,
          updatedAt: now,
        },
      });
    }
    const counts = { inserted: rows.length - updated, updated };
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId,
      action: "commerce.shipping.serviceability_imported",
      targetType: SERVICEABILITY_TARGET,
      targetId: null,
      metadata: safeAuditMetadata({
        row_count: rows.length,
        inserted_count: counts.inserted,
        updated_count: counts.updated,
        shiprocket_count: rows.filter((row) => row.courier === "shiprocket").length,
        manual_count: rows.filter((row) => row.courier === "manual").length,
        import_digest: importDigest,
      }),
    });
    return counts;
  });
}

export type ServiceabilitySummary = Readonly<{
  total: number;
  deliverable: number;
}>;

/** Counts and one page of rows, optionally those whose PIN starts with a prefix. */
export async function readServiceabilityPage(pinPrefix: string | undefined, page = 1) {
  const prefix = pinPrefix && /^[0-9]{1,6}$/.test(pinPrefix) ? pinPrefix : undefined;
  const [summary] = await db.select({
    total: count(),
    deliverable: sql<number>`count(*) FILTER (WHERE ${shippingServiceability.active} AND ${inArray(shippingServiceability.stateCode, [...deliverableStateCodes])})`,
  }).from(shippingServiceability);
  const filter = prefix ? like(shippingServiceability.postalCode, `${prefix}%`) : undefined;
  const [matching] = await db.select({ total: count() }).from(shippingServiceability).where(filter);
  const rows = await db.select().from(shippingServiceability)
    .where(filter)
    .orderBy(shippingServiceability.postalCode)
    .limit(SERVICEABILITY_LIST_LIMIT)
    .offset(pageOffset(page, SERVICEABILITY_LIST_LIMIT));
  const total = Number(matching?.total ?? 0);
  return {
    summary: { total: Number(summary?.total ?? 0), deliverable: Number(summary?.deliverable ?? 0) },
    prefix: prefix ?? null,
    matching: total,
    page,
    totalPages: Math.max(1, Math.ceil(total / SERVICEABILITY_LIST_LIMIT)),
    rows,
  };
}

/** The release-gate readiness check: at least one deliverable PIN. */
export function deliverableServiceabilityCondition() {
  return and(
    eq(shippingServiceability.active, true),
    inArray(shippingServiceability.stateCode, [...deliverableStateCodes]),
    sql`${shippingServiceability.courier} IS NOT NULL`,
  );
}
