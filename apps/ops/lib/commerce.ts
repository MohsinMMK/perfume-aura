"use server";

import { randomUUID } from "node:crypto";

import {
  commerceInquiries,
  inquiryNotificationOutbox,
  commerceOrderItems,
  commerceOrders,
  commerceReturns,
  commerceReturnItems,
  commerceSettings,
  and,
  availableToOrder,
  checkoutTaxTreatments,
  count,
  db,
  desc,
  eq,
  inArray,
  opsAuditEvents,
  paymentAttempts,
  productPublications,
  productMedia,
  productVariants,
  products,
  promotions,
  reviews,
  shippingServiceability,
  sql,
  variantPrices,
  type ServiceabilityRow,
} from "@perfume-aura/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionError, actionOk, type ActionResult, zodFieldErrors } from "@/lib/action-result";
import {
  changedApprovedRecordRequiresReset,
  reviewedPublicationContentChanged,
  type ReviewedPublicationContent,
} from "@/lib/catalog-approval-policy";
import { parseOrderPaymentFilter, parseOrderStage } from "@/lib/commerce-fulfilment";
import {
  cancelPaidOrder,
  orderCancelSchema,
  readOrderCancelForm,
} from "@/lib/commerce-order-cancel";
import {
  readCommerceOrders,
  readOrdersToPackCount,
  readRefundsDueCount,
  type CommerceOrderRow,
} from "@/lib/commerce-order-list";
import {
  prepareRefund,
  prepareRefundResend,
  readRefundRequestForm,
  REFUND_UNKNOWN_MESSAGE,
  refundRequestSchema,
  refundResendSchema,
  sendRefund,
} from "@/lib/commerce-refunds";
import {
  findPublicationBlockers,
  placeInSeriesCollection,
  productPhotoSchema,
  readableField,
  setProductPhoto,
} from "@/lib/commerce-catalog";
import { CommerceRefusal, runCommerceChange, runCommerceChangeFor } from "@/lib/commerce-refusal";
import {
  parcelReceivedSchema,
  readParcelReceivedForm,
  readReturnStatusForm,
  receiveReturnedParcel,
  returnStatusSchema,
  updateReturnStatus,
} from "@/lib/commerce-returns";
import {
  applyServiceabilityImport,
  applyServiceabilityUpdate,
  countServiceabilityImport,
  deliverableServiceabilityCondition,
  readServiceabilityPage,
  readShippingServiceabilityForm,
  ServiceabilityUpdateError,
  shippingServiceabilityFormSchema,
  type ServiceabilityImportCounts,
} from "@/lib/commerce-serviceability";
import {
  bookedParcelSchema,
  bookingCancelSchema,
  bookShipment,
  cancelBooking,
  courierSearchSchema,
  getShippingLabel,
  listRoadCouriers,
  readBookingForm,
  refreshTracking,
  schedulePickup,
  shipmentBookingSchema,
} from "@/lib/commerce-booking";
import type { RoadCourier } from "@/lib/shiprocket";
import { readCommerceOrderDetail, type CommerceOrderDetail } from "@/lib/commerce-order-detail";
import {
  applyShipmentUpdate,
  clearShipmentTracking,
  readShipmentTrackingClearForm,
  readShipmentUpdateForm,
  shipmentTrackingClearSchema,
  shipmentUpdateSchema,
} from "@/lib/commerce-shipments";
import { hasOpsCapability } from "@/lib/ops-access";
import { parsePage, type PaginatedResult } from "@/lib/pagination";
import {
  SERVICEABILITY_IMPORT_ERROR_LIMIT,
  SERVICEABILITY_IMPORT_MAX_CHARACTERS,
  validateServiceabilityImport,
  type ServiceabilityImportRowError,
} from "@/lib/serviceability-import";
import { safeAuditMetadata } from "@/lib/ops-audit";
import { requireCapability } from "@/lib/session";

export type CommerceOverview = {
  catalogBlocked: number;
  ordersToPack: number;
  openOrders: number;
  /** Null for staff who cannot manage payments, so they never read a false zero. */
  paymentAttention: number | null;
  refundsDue: number | null;
  pendingReviews: number;
  newInquiries: number;
  openReturns: number;
  checkoutEnabled: boolean;
};

export async function getCommerceOverview(): Promise<CommerceOverview> {
  const session = await requireCapability("commerce.view");
  const canManagePayments = hasOpsCapability(
    session.user.role,
    "commerce.refunds.manage",
  );
  const canManageReleaseGates = hasOpsCapability(
    session.user.role,
    "commerce.release-gates.manage",
  );

  const [catalogRows, ordersToPack, orderRows, paymentRows, refundsDue, reviewRows, inquiryRows, returnRows, settingsRows] =
    await Promise.all([
      db.select({ total: count(productPublications.productId) }).from(productPublications).where(sql`${productPublications.status} <> 'published'`),
      readOrdersToPackCount(),
      db.select({ total: count(commerceOrders.id) }).from(commerceOrders).where(sql`${commerceOrders.status} NOT IN ('delivered', 'cancelled', 'returned')`),
      canManagePayments
        ? db.select({ total: count(paymentAttempts.id) }).from(paymentAttempts).where(sql`${paymentAttempts.provider} = 'cashfree' AND ${paymentAttempts.status} IN ('pending', 'failed')`)
        : null,
      canManagePayments ? readRefundsDueCount() : null,
      db.select({ total: count(reviews.id) }).from(reviews).where(eq(reviews.status, "pending")),
      db.select({ total: count(commerceInquiries.id) }).from(commerceInquiries).where(eq(commerceInquiries.status, "new")),
      db.select({ total: count(commerceReturns.id) }).from(commerceReturns).where(sql`${commerceReturns.status} NOT IN ('refunded', 'rejected', 'cancelled')`),
      canManageReleaseGates
        ? db.select({ checkoutEnabled: commerceSettings.checkoutEnabled }).from(commerceSettings).where(eq(commerceSettings.id, "primary")).limit(1)
        : Promise.resolve([]),
    ]);

  return {
    catalogBlocked: Number(catalogRows[0]?.total ?? 0),
    ordersToPack,
    openOrders: Number(orderRows[0]?.total ?? 0),
    paymentAttention: paymentRows && Number(paymentRows[0]?.total ?? 0),
    refundsDue,
    pendingReviews: Number(reviewRows[0]?.total ?? 0),
    newInquiries: Number(inquiryRows[0]?.total ?? 0),
    openReturns: Number(returnRows[0]?.total ?? 0),
    checkoutEnabled: settingsRows[0]?.checkoutEnabled ?? false,
  };
}

export type CommerceCatalogRow = {
  productId: string;
  internalName: string;
  publicName: string | null;
  publicSlug: string | null;
  status: "draft" | "blocked" | "approved" | "published" | "withdrawn" | null;
  legalApprovedAt: Date | null;
  contentApprovedAt: Date | null;
  mediaApprovedAt: Date | null;
  pricedVariantCount: number;
  activeVariantCount: number;
  featuredRank: number | null;
};

export async function listCommerceCatalog(): Promise<CommerceCatalogRow[]> {
  await requireCapability("catalog.manage-commercials");
  return db
    .select({
      productId: products.id,
      internalName: products.name,
      publicName: productPublications.publicName,
      publicSlug: productPublications.publicSlug,
      status: productPublications.status,
      legalApprovedAt: productPublications.legalApprovedAt,
      legalApprovalReference: productPublications.legalApprovalReference,
      contentApprovedAt: productPublications.contentApprovedAt,
      contentApprovalReference: productPublications.contentApprovalReference,
      mediaApprovedAt: productPublications.mediaApprovedAt,
      mediaApprovalReference: productPublications.mediaApprovalReference,
      pricedVariantCount: sql<number>`(
        select count(*)::int from product_variants pv
        inner join variant_prices vp on vp.variant_id = pv.id
        where pv.product_id = ${products.id}
          and pv.status = 'active'
          and vp.active = true
          and vp.approved_at is not null
          and vp.approval_reference is not null
          and vp.amount_minor > 0
          and pv.cost_cents > 0
          and ${availableToOrder(sql`pv.id`)} > 0
      )`,
      activeVariantCount: sql<number>`(
        select count(*)::int from product_variants pv
        where pv.product_id = ${products.id} and pv.status = 'active'
      )`,
      featuredRank: productPublications.featuredRank,
    })
    .from(products)
    .leftJoin(productPublications, eq(productPublications.productId, products.id))
    .where(eq(products.status, "active"))
    .orderBy(sql`${productPublications.featuredRank} nulls last`, products.name);
}

export async function getCommerceCatalogProduct(productId: string) {
  await requireCapability("catalog.manage-commercials");
  const [product] = await db
    .select({
      productId: products.id,
      internalName: products.name,
      productStatus: products.status,
      publicName: productPublications.publicName,
      publicSlug: productPublications.publicSlug,
      scentFamily: productPublications.scentFamily,
      audience: productPublications.audience,
      season: productPublications.season,
      concentration: productPublications.concentration,
      topNotes: productPublications.topNotes,
      heartNotes: productPublications.heartNotes,
      baseNotes: productPublications.baseNotes,
      intensity: productPublications.intensity,
      occasion: productPublications.occasion,
      longevityGuidance: productPublications.longevityGuidance,
      sillage: productPublications.sillage,
      ingredients: productPublications.ingredients,
      usageInstructions: productPublications.usageInstructions,
      shortDescription: productPublications.shortDescription,
      longDescription: productPublications.longDescription,
      seoTitle: productPublications.seoTitle,
      seoDescription: productPublications.seoDescription,
      status: productPublications.status,
      legalApprovedAt: productPublications.legalApprovedAt,
      legalApprovalReference: productPublications.legalApprovalReference,
      contentApprovedAt: productPublications.contentApprovedAt,
      contentApprovalReference: productPublications.contentApprovalReference,
      mediaApprovedAt: productPublications.mediaApprovedAt,
      mediaApprovalReference: productPublications.mediaApprovalReference,
      featuredRank: productPublications.featuredRank,
      updatedAt: productPublications.updatedAt,
    })
    .from(products)
    .leftJoin(productPublications, eq(productPublications.productId, products.id))
    .where(eq(products.id, productId))
    .limit(1);
  if (!product) return null;
  const [variants, media] = await Promise.all([
    db
      .select({
        id: productVariants.id,
        sku: productVariants.sku,
        sizeMl: productVariants.sizeMl,
        status: productVariants.status,
        quantityOnHand: productVariants.quantityOnHand,
        qtyReserved: productVariants.qtyReserved,
        amountMinor: variantPrices.amountMinor,
        priceActive: variantPrices.active,
        priceApprovedAt: variantPrices.approvedAt,
        priceApprovalReference: variantPrices.approvalReference,
        priceUpdatedAt: variantPrices.updatedAt,
      })
      .from(productVariants)
      .leftJoin(variantPrices, eq(variantPrices.variantId, productVariants.id))
      .where(eq(productVariants.productId, productId))
      .orderBy(productVariants.sizeMl),
    db
      .select({
        id: productMedia.id,
        kind: productMedia.kind,
        storageKey: productMedia.storageKey,
        altText: productMedia.altText,
        width: productMedia.width,
        height: productMedia.height,
        position: productMedia.position,
        approvedAt: productMedia.approvedAt,
        approvalReference: productMedia.approvalReference,
        updatedAt: productMedia.updatedAt,
      })
      .from(productMedia)
      .where(eq(productMedia.productId, productId)),
  ]);
  return { product, variants, media };
}

const catalogVariantPriceSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  expectedUpdatedAt: z.union([z.literal("missing"), z.string().datetime({ offset: true })]),
  amountMinor: z.number().int().positive(),
  active: z.boolean(),
  approved: z.boolean(),
  approvalReference: z.string().trim().max(240).optional(),
}).superRefine((value, context) => {
  if (value.approved && (!value.approvalReference || value.approvalReference.length < 3)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["approvalReference"], message: "An approved price evidence reference is required." });
  }
});

export async function updateCatalogVariantPriceAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("catalog.manage-commercials");
  const amountRupees = Number(String(formData.get("amount") ?? ""));
  const parsed = catalogVariantPriceSchema.safeParse({
    productId: formData.get("productId"),
    variantId: formData.get("variantId"),
    expectedUpdatedAt: formData.get("expectedUpdatedAt"),
    amountMinor: Number.isFinite(amountRupees) ? Math.round(amountRupees * 100) : Number.NaN,
    active: formData.get("active") === "on",
    approved: formData.get("approved") === "on",
    approvalReference: formData.get("approvalReference"),
  });
  if (!parsed.success) return actionError("Variant price was not saved.", zodFieldErrors(parsed.error));

  const outcome = await runCommerceChangeFor(() => db.transaction(async (transaction) => {
    const [variant] = await transaction.select({ id: productVariants.id, productId: productVariants.productId })
      .from(productVariants).where(eq(productVariants.id, parsed.data.variantId)).for("update").limit(1);
    if (!variant || variant.productId !== parsed.data.productId) throw new Error("Variant was not found for this product");
    const [current] = await transaction.select({
      amountMinor: variantPrices.amountMinor,
      active: variantPrices.active,
      approvedAt: variantPrices.approvedAt,
      updatedAt: variantPrices.updatedAt,
    }).from(variantPrices).where(eq(variantPrices.variantId, variant.id)).for("update").limit(1);
    if ((current && parsed.data.expectedUpdatedAt !== current.updatedAt.toISOString()) || (!current && parsed.data.expectedUpdatedAt !== "missing")) {
      throw new CommerceRefusal("This price changed after the page loaded. Reload and try again.");
    }
    const priceChanged = Boolean(current && (
      current.amountMinor !== parsed.data.amountMinor ||
      current.active !== parsed.data.active
    ));
    if (changedApprovedRecordRequiresReset({
      changed: priceChanged,
      existingApprovedAt: current?.approvedAt,
      requestedApproved: parsed.data.approved,
    })) return false;
    const now = new Date();
    const values = {
      currency: "INR",
      amountMinor: parsed.data.amountMinor,
      active: parsed.data.active,
      approvedAt: parsed.data.approved ? current?.approvedAt ?? now : null,
      approvalReference: parsed.data.approved ? parsed.data.approvalReference : null,
      updatedAt: now,
    } as const;
    await transaction.insert(variantPrices).values({ variantId: variant.id, ...values })
      .onConflictDoUpdate({ target: variantPrices.variantId, set: values });
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(), actorUserId: session.user.id,
      action: "commerce.catalog.variant_price_updated", targetType: "variant_price", targetId: variant.id,
      metadata: safeAuditMetadata({ from_amount_minor: current?.amountMinor ?? null, to_amount_minor: parsed.data.amountMinor, from_active: current?.active ?? false, to_active: parsed.data.active, approved: parsed.data.approved }),
    });
    return true;
  }));
  if (!outcome.ok) return outcome;
  const saved = outcome.data;
  if (!saved) {
    return actionError("Changed prices must first be saved unapproved, then reviewed and approved in a separate action.");
  }
  revalidatePath("/commerce/catalog");
  revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  return actionOk();
}

export async function setProductPhotoAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("catalog.manage-commercials");
  const parsed = productPhotoSchema.safeParse({
    productId: formData.get("productId"), path: formData.get("path"), altText: formData.get("altText"),
  });
  if (!parsed.success) return actionError("The photo was not saved.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => setProductPhoto(parsed.data, session.user.id));
  if (result.ok) revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  return result;
}

const catalogMediaSchema = z.object({
  productId: z.string().uuid(),
  mediaId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  altText: z.string().trim().min(5).max(500),
  position: z.number().int().nonnegative(),
  approved: z.boolean(),
  approvalReference: z.string().trim().max(240).optional(),
}).superRefine((value, context) => {
  if (value.approved && (!value.approvalReference || value.approvalReference.length < 3)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["approvalReference"], message: "An approved media evidence reference is required." });
  }
});

export async function updateCatalogMediaAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("catalog.manage-commercials");
  const parsed = catalogMediaSchema.safeParse({
    productId: formData.get("productId"), mediaId: formData.get("mediaId"), expectedUpdatedAt: formData.get("expectedUpdatedAt"),
    altText: formData.get("altText"), position: Number(formData.get("position")),
    approved: formData.get("approved") === "on", approvalReference: formData.get("approvalReference"),
  });
  if (!parsed.success) return actionError("Media metadata was not saved.", zodFieldErrors(parsed.error));
  const outcome = await runCommerceChangeFor(() => db.transaction(async (transaction) => {
    const [current] = await transaction.select({
      id: productMedia.id, productId: productMedia.productId, altText: productMedia.altText,
      position: productMedia.position, approvedAt: productMedia.approvedAt,
      updatedAt: productMedia.updatedAt,
    }).from(productMedia).where(eq(productMedia.id, parsed.data.mediaId)).for("update").limit(1);
    if (!current || current.productId !== parsed.data.productId) throw new Error("Media was not found for this product");
    if (current.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt) throw new CommerceRefusal("This photo changed after the page loaded. Reload and try again.");
    const metadataChanged = current.altText !== parsed.data.altText ||
      current.position !== parsed.data.position;
    if (changedApprovedRecordRequiresReset({
      changed: metadataChanged,
      existingApprovedAt: current.approvedAt,
      requestedApproved: parsed.data.approved,
    })) return false;
    const now = new Date();
    await transaction.update(productMedia).set({
      altText: parsed.data.altText, position: parsed.data.position,
      approvedAt: parsed.data.approved ? current.approvedAt ?? now : null,
      approvalReference: parsed.data.approved ? parsed.data.approvalReference : null,
      updatedAt: now,
    }).where(eq(productMedia.id, current.id));
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(), actorUserId: session.user.id,
      action: "commerce.catalog.media_metadata_updated", targetType: "product_media", targetId: current.id,
      metadata: safeAuditMetadata({ from_position: current.position, to_position: parsed.data.position, alt_text_changed: current.altText !== parsed.data.altText, approved: parsed.data.approved }),
    });
    return true;
  }));
  if (!outcome.ok) return outcome;
  const saved = outcome.data;
  if (!saved) {
    return actionError("Changed media metadata must first be saved unapproved, then reviewed and approved in a separate action.");
  }
  revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  return actionOk();
}

const catalogPublicationSchema = z.object({
  productId: z.string().uuid(),
  expectedUpdatedAt: z.union([z.literal("missing"), z.string().datetime({ offset: true })]),
  publicName: z.string().trim().min(2).max(200),
  publicSlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(220),
  scentFamily: z.string().trim().max(120).optional(),
  audience: z.string().trim().max(120).optional(),
  season: z.string().trim().max(160).optional(),
  concentration: z.string().trim().max(120).optional(),
  topNotes: z.string().trim().max(500).optional(),
  heartNotes: z.string().trim().max(500).optional(),
  baseNotes: z.string().trim().max(500).optional(),
  intensity: z.string().trim().max(120).optional(),
  occasion: z.string().trim().max(240).optional(),
  longevityGuidance: z.string().trim().max(500).optional(),
  sillage: z.string().trim().max(120).optional(),
  ingredients: z.string().trim().max(2_000).optional(),
  usageInstructions: z.string().trim().max(2_000).optional(),
  shortDescription: z.string().trim().min(10).max(500),
  longDescription: z.string().trim().min(20).max(5_000),
  seoTitle: z.string().trim().min(5).max(70),
  seoDescription: z.string().trim().min(20).max(170),
  status: z.enum(["draft", "blocked", "approved", "published", "withdrawn"]),
  featuredRank: z.number().int().nonnegative().nullable(),
  legalApproved: z.boolean(),
  legalApprovalReference: z.string().trim().max(240).optional(),
  contentApproved: z.boolean(),
  contentApprovalReference: z.string().trim().max(240).optional(),
  mediaApproved: z.boolean(),
  mediaApprovalReference: z.string().trim().max(240).optional(),
}).superRefine((value, context) => {
  for (const [approved, reference, path] of [
    [value.legalApproved, value.legalApprovalReference, "legalApprovalReference"],
    [value.contentApproved, value.contentApprovalReference, "contentApprovalReference"],
    [value.mediaApproved, value.mediaApprovalReference, "mediaApprovalReference"],
  ] as const) {
    if (approved && (!reference || reference.length < 3)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [path],
        message: "Record the approved evidence reference.",
      });
    }
  }
  if (value.status === "approved" || value.status === "published") {
    const missing = ([
      ["scentFamily", value.scentFamily],
      ["audience", value.audience],
      ["season", value.season],
      ["concentration", value.concentration],
      ["topNotes", value.topNotes],
      ["heartNotes", value.heartNotes],
      ["baseNotes", value.baseNotes],
      ["intensity", value.intensity],
      ["occasion", value.occasion],
      ["longevityGuidance", value.longevityGuidance],
      ["sillage", value.sillage],
      ["ingredients", value.ingredients],
      ["usageInstructions", value.usageInstructions],
    ] as const).filter(([, fieldValue]) => !fieldValue?.trim()).map(([field]) => field);
    if (missing[0]) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [missing[0]],
        message: `Fill in ${missing.map(readableField).join(", ")} before approving.`,
      });
    }
  }
});

function optionalText(value: string | undefined): string | null {
  return value?.trim() || null;
}

function noteList(value: string | undefined): string[] | null {
  const notes = value?.split(",").map((note) => note.trim()).filter(Boolean) ?? [];
  return notes.length > 0 ? [...new Set(notes)] : null;
}

export async function updateCatalogPublicationAction(
  formData: FormData,
): Promise<ActionResult> {
  const session = await requireCapability("catalog.manage-commercials");
  const featuredRankRaw = String(formData.get("featuredRank") ?? "").trim();
  const parsed = catalogPublicationSchema.safeParse({
    productId: formData.get("productId"),
    expectedUpdatedAt: formData.get("expectedUpdatedAt"),
    publicName: formData.get("publicName"),
    publicSlug: formData.get("publicSlug"),
    scentFamily: formData.get("scentFamily"),
    audience: formData.get("audience"),
    season: formData.get("season"),
    concentration: formData.get("concentration"),
    topNotes: formData.get("topNotes"),
    heartNotes: formData.get("heartNotes"),
    baseNotes: formData.get("baseNotes"),
    intensity: formData.get("intensity"),
    occasion: formData.get("occasion"),
    longevityGuidance: formData.get("longevityGuidance"),
    sillage: formData.get("sillage"),
    ingredients: formData.get("ingredients"),
    usageInstructions: formData.get("usageInstructions"),
    shortDescription: formData.get("shortDescription"),
    longDescription: formData.get("longDescription"),
    seoTitle: formData.get("seoTitle"),
    seoDescription: formData.get("seoDescription"),
    status: formData.get("status"),
    featuredRank: featuredRankRaw === "" ? null : Number(featuredRankRaw),
    legalApproved: formData.get("legalApproved") === "on",
    legalApprovalReference: formData.get("legalApprovalReference"),
    contentApproved: formData.get("contentApproved") === "on",
    contentApprovalReference: formData.get("contentApprovalReference"),
    mediaApproved: formData.get("mediaApproved") === "on",
    mediaApprovalReference: formData.get("mediaApprovalReference"),
  });
  if (!parsed.success) {
    return actionError("Catalog review was not saved.", zodFieldErrors(parsed.error));
  }

  const outcome = await runCommerceChangeFor(() => db.transaction(async (transaction) => {
    const [product] = await transaction
      .select({ id: products.id, status: products.status })
      .from(products)
      .where(eq(products.id, parsed.data.productId))
      .for("update")
      .limit(1);
    if (!product) throw new Error("Product was not found");
    const [current] = await transaction
      .select({
        status: productPublications.status,
        publicName: productPublications.publicName,
        publicSlug: productPublications.publicSlug,
        scentFamily: productPublications.scentFamily,
        audience: productPublications.audience,
        season: productPublications.season,
        concentration: productPublications.concentration,
        topNotes: productPublications.topNotes,
        heartNotes: productPublications.heartNotes,
        baseNotes: productPublications.baseNotes,
        intensity: productPublications.intensity,
        occasion: productPublications.occasion,
        longevityGuidance: productPublications.longevityGuidance,
        sillage: productPublications.sillage,
        ingredients: productPublications.ingredients,
        usageInstructions: productPublications.usageInstructions,
        shortDescription: productPublications.shortDescription,
        longDescription: productPublications.longDescription,
        seoTitle: productPublications.seoTitle,
        seoDescription: productPublications.seoDescription,
        updatedAt: productPublications.updatedAt,
        legalApprovedAt: productPublications.legalApprovedAt,
        contentApprovedAt: productPublications.contentApprovedAt,
        mediaApprovedAt: productPublications.mediaApprovedAt,
        publishedAt: productPublications.publishedAt,
      })
      .from(productPublications)
      .where(eq(productPublications.productId, product.id))
      .for("update")
      .limit(1);
    if (
      (current && parsed.data.expectedUpdatedAt !== current.updatedAt.toISOString()) ||
      (!current && parsed.data.expectedUpdatedAt !== "missing")
    ) {
      throw new CommerceRefusal("This catalog review changed after the page loaded. Reload and try again.");
    }

    const reviewedContent: ReviewedPublicationContent = {
      baseNotes: noteList(parsed.data.baseNotes),
      heartNotes: noteList(parsed.data.heartNotes),
      topNotes: noteList(parsed.data.topNotes),
      contentFields: {
        publicName: parsed.data.publicName,
        publicSlug: parsed.data.publicSlug,
        scentFamily: optionalText(parsed.data.scentFamily),
        audience: optionalText(parsed.data.audience),
        season: optionalText(parsed.data.season),
        concentration: optionalText(parsed.data.concentration),
        intensity: optionalText(parsed.data.intensity),
        occasion: optionalText(parsed.data.occasion),
        longevityGuidance: optionalText(parsed.data.longevityGuidance),
        sillage: optionalText(parsed.data.sillage),
        ingredients: optionalText(parsed.data.ingredients),
        usageInstructions: optionalText(parsed.data.usageInstructions),
        shortDescription: parsed.data.shortDescription,
        longDescription: parsed.data.longDescription,
        seoTitle: parsed.data.seoTitle,
        seoDescription: parsed.data.seoDescription,
      },
    };
    const contentChanged = Boolean(current && reviewedPublicationContentChanged({
      baseNotes: current.baseNotes,
      heartNotes: current.heartNotes,
      topNotes: current.topNotes,
      contentFields: {
        publicName: current.publicName,
        publicSlug: current.publicSlug,
        scentFamily: current.scentFamily,
        audience: current.audience,
        season: current.season,
        concentration: current.concentration,
        intensity: current.intensity,
        occasion: current.occasion,
        longevityGuidance: current.longevityGuidance,
        sillage: current.sillage,
        ingredients: current.ingredients,
        usageInstructions: current.usageInstructions,
        shortDescription: current.shortDescription,
        longDescription: current.longDescription,
        seoTitle: current.seoTitle,
        seoDescription: current.seoDescription,
      },
    }, reviewedContent));
    if (contentChanged && (parsed.data.legalApproved || parsed.data.contentApproved)) {
      return { approvalResetRequired: true as const };
    }

    if (parsed.data.status === "approved" || parsed.data.status === "published") {
      if (!parsed.data.legalApproved || !parsed.data.contentApproved || !parsed.data.mediaApproved) {
        throw new CommerceRefusal("Tick the legal, content and media approvals before approving or publishing.");
      }
      const blockers = await findPublicationBlockers(transaction, product.id, reviewedContent, current?.status !== "published");
      if (blockers.length > 0) {
        throw new CommerceRefusal(`Not ready to approve or publish: ${blockers.join("; ")}.`);
      }
    }

    const now = new Date();
    const values = {
      publicName: parsed.data.publicName,
      publicSlug: parsed.data.publicSlug,
      scentFamily: reviewedContent.contentFields.scentFamily,
      audience: reviewedContent.contentFields.audience,
      season: reviewedContent.contentFields.season,
      concentration: reviewedContent.contentFields.concentration,
      topNotes: reviewedContent.topNotes ? [...reviewedContent.topNotes] : null,
      heartNotes: reviewedContent.heartNotes ? [...reviewedContent.heartNotes] : null,
      baseNotes: reviewedContent.baseNotes ? [...reviewedContent.baseNotes] : null,
      intensity: reviewedContent.contentFields.intensity,
      occasion: reviewedContent.contentFields.occasion,
      longevityGuidance: reviewedContent.contentFields.longevityGuidance,
      sillage: reviewedContent.contentFields.sillage,
      ingredients: reviewedContent.contentFields.ingredients,
      usageInstructions: reviewedContent.contentFields.usageInstructions,
      shortDescription: parsed.data.shortDescription,
      longDescription: parsed.data.longDescription,
      seoTitle: parsed.data.seoTitle,
      seoDescription: parsed.data.seoDescription,
      status: parsed.data.status,
      legalApprovedAt: parsed.data.legalApproved ? current?.legalApprovedAt ?? now : null,
      legalApprovalReference: parsed.data.legalApproved ? parsed.data.legalApprovalReference : null,
      contentApprovedAt: parsed.data.contentApproved ? current?.contentApprovedAt ?? now : null,
      contentApprovalReference: parsed.data.contentApproved ? parsed.data.contentApprovalReference : null,
      mediaApprovedAt: parsed.data.mediaApproved ? current?.mediaApprovedAt ?? now : null,
      mediaApprovalReference: parsed.data.mediaApproved ? parsed.data.mediaApprovalReference : null,
      publishedAt:
        parsed.data.status === "published"
          ? contentChanged ? now : current?.publishedAt ?? now
          : null,
      featuredRank: parsed.data.featuredRank,
      updatedAt: now,
    } as const;
    await transaction
      .insert(productPublications)
      .values({ productId: product.id, ...values })
      .onConflictDoUpdate({ target: productPublications.productId, set: values });
    if (parsed.data.status === "published") await placeInSeriesCollection(transaction, product.id);
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "commerce.catalog.publication_updated",
      targetType: "product_publication",
      targetId: product.id,
      metadata: safeAuditMetadata({
        from_status: current?.status ?? "not_started",
        to_status: parsed.data.status,
        legal_approved: parsed.data.legalApproved,
        content_approved: parsed.data.contentApproved,
        media_approved: parsed.data.mediaApproved,
      }),
    });
    return { approvalResetRequired: false as const };
  }));
  if (!outcome.ok) return outcome;
  const saved = outcome.data;

  if (saved.approvalResetRequired) {
    return actionError("Changed public content must first be saved as draft with legal and content approvals cleared, then reviewed and approved in a separate action.");
  }

  revalidatePath("/commerce/catalog");
  revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  revalidatePath(`/products/${parsed.data.productId}`);
  return actionOk();
}

export type { CommerceOrderRow } from "@/lib/commerce-order-list";

export async function listCommerceOrders(
  filters: Readonly<{ stage?: string; payment?: string; page?: string }> = {},
): Promise<PaginatedResult<CommerceOrderRow>> {
  const session = await requireCapability("commerce.view");
  return readCommerceOrders({
    stage: parseOrderStage(filters.stage),
    payment: parseOrderPaymentFilter(filters.payment),
    page: parsePage(filters.page),
    canManagePayments: hasOpsCapability(session.user.role, "commerce.refunds.manage"),
  });
}

/** Paid orders waiting to be packed; staff see the count, not the payment. */
export async function countOrdersToPack(): Promise<number> {
  await requireCapability("commerce.view");
  return readOrdersToPackCount();
}

export type { CommerceOrderDetail } from "@/lib/commerce-order-detail";

export async function getCommerceOrderDetail(orderNumber: string): Promise<CommerceOrderDetail | null> {
  const session = await requireCapability("commerce.view");
  return readCommerceOrderDetail(orderNumber, {
    canManagePayments: hasOpsCapability(session.user.role, "commerce.refunds.manage"),
  });
}

function revalidateOrderScreens() {
  revalidatePath("/commerce/orders");
  revalidatePath("/(dashboard)/commerce/orders/[orderNumber]", "page");
  revalidatePath("/commerce");
  revalidatePath("/dashboard");
}

function revalidateStockScreens() {
  revalidatePath("/stock");
  revalidatePath("/stock/low");
}

export async function updateShipmentAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = shipmentUpdateSchema.safeParse(readShipmentUpdateForm(formData));
  if (!parsed.success) return actionError("Shipment was not updated.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => applyShipmentUpdate(parsed.data, session.user.id));
  if (result.ok) revalidateOrderScreens();
  return result;
}

export async function clearShipmentTrackingAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = shipmentTrackingClearSchema.safeParse(readShipmentTrackingClearForm(formData));
  if (!parsed.success) return actionError("Courier and tracking number were not cleared.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => clearShipmentTracking(parsed.data, session.user.id));
  if (result.ok) revalidateOrderScreens();
  return result;
}

/** Road couriers and prices for a packed parcel; saves nothing. */
export async function findRoadCouriersAction(formData: FormData): Promise<ActionResult<RoadCourier[]>> {
  await requireCapability("commerce.shipments.update");
  const parsed = courierSearchSchema.safeParse(readBookingForm(formData));
  if (!parsed.success) return actionError("Check the parcel's weight and size.", zodFieldErrors(parsed.error));

  let couriers: RoadCourier[] = [];
  const result = await runCommerceChange(async () => {
    couriers = await listRoadCouriers(parsed.data);
  });
  return result.ok ? actionOk(couriers) : result;
}

export async function bookShipmentAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = shipmentBookingSchema.safeParse(readBookingForm(formData));
  if (!parsed.success) return actionError("The parcel was not booked.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => bookShipment(parsed.data, session.user.id));
  // A refused booking may still have left an unfinished one to show.
  revalidateOrderScreens();
  return result;
}

export async function cancelBookingAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = bookingCancelSchema.safeParse(readBookingForm(formData));
  if (!parsed.success) return actionError("The booking was not cancelled.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => cancelBooking(parsed.data, session.user.id));
  revalidateOrderScreens();
  return result;
}

export async function schedulePickupAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = bookedParcelSchema.safeParse(readBookingForm(formData));
  if (!parsed.success) return actionError("The pickup was not requested.");

  const result = await runCommerceChange(() => schedulePickup(parsed.data.orderId, session.user.id));
  if (result.ok) revalidateOrderScreens();
  return result;
}

export async function refreshTrackingAction(formData: FormData): Promise<ActionResult> {
  await requireCapability("commerce.shipments.update");
  const parsed = bookedParcelSchema.safeParse(readBookingForm(formData));
  if (!parsed.success) return actionError("Tracking was not refreshed.");

  const result = await runCommerceChange(() => refreshTracking(parsed.data.orderId));
  if (result.ok) revalidateOrderScreens();
  return result;
}

/** The label PDF's https address, made on request and never stored. */
export async function getShippingLabelAction(formData: FormData): Promise<ActionResult<string>> {
  await requireCapability("commerce.shipments.update");
  const parsed = bookedParcelSchema.safeParse(readBookingForm(formData));
  if (!parsed.success) return actionError("The label was not made.");

  let url = "";
  const result = await runCommerceChange(async () => {
    url = await getShippingLabel(parsed.data.orderId);
  });
  return result.ok ? actionOk(url) : result;
}

/**
 * Sends a saved refund and reports the outcome. An unknown outcome is not a
 * failure: the refund stays reserved until Cashfree confirms it.
 */
async function sendRefundForForm(refundId: string): Promise<ActionResult> {
  const outcome = await sendRefund(refundId);
  return outcome === "accepted" ? actionOk() : actionError(REFUND_UNKNOWN_MESSAGE);
}

export async function requestRefundAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.refunds.manage");
  const parsed = refundRequestSchema.safeParse(readRefundRequestForm(formData));
  if (!parsed.success) return actionError("Refund was not requested.", zodFieldErrors(parsed.error));

  let result: ActionResult = actionOk();
  const saved = await runCommerceChange(async () => {
    const refund = await prepareRefund(parsed.data, session.user.id);
    // A repeated submit finds the refund already sent, or being sent.
    if (!refund.isRepeat) result = await sendRefundForForm(refund.refundId);
  });
  if (!saved.ok) return saved;
  revalidateOrderScreens();
  return result;
}

export async function resendRefundAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.refunds.manage");
  const parsed = refundResendSchema.safeParse({ refundId: formData.get("refundId") });
  if (!parsed.success) return actionError("Refund was not sent again.");

  const checked = await runCommerceChange(() => prepareRefundResend(parsed.data.refundId, session.user.id));
  if (!checked.ok) return checked;
  const result = await sendRefundForForm(parsed.data.refundId);
  revalidateOrderScreens();
  return result;
}

/**
 * Cancels a paid order before dispatch. The cancellation commits first; the
 * refund is then sent, and stays visible on the order when Cashfree does not
 * confirm it.
 */
export async function cancelOrderAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.refunds.manage");
  const parsed = orderCancelSchema.safeParse(readOrderCancelForm(formData));
  if (!parsed.success) return actionError("Order was not cancelled.", zodFieldErrors(parsed.error));

  const cancelled = await runCommerceChange(async () => {
    const refundId = await cancelPaidOrder(parsed.data, session.user.id);
    if (refundId) await sendRefund(refundId);
  });
  if (cancelled.ok) {
    revalidateOrderScreens();
    revalidateStockScreens();
  }
  return cancelled;
}

export async function receiveReturnedParcelAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = parcelReceivedSchema.safeParse(readParcelReceivedForm(formData));
  if (!parsed.success) return actionError("Parcel was not received.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => receiveReturnedParcel(parsed.data, session.user.id));
  if (result.ok) {
    revalidateOrderScreens();
    revalidateStockScreens();
  }
  return result;
}

export async function listCommerceReviews() {
  await requireCapability("commerce.reviews.moderate");
  return db
    .select({
      id: reviews.id,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      status: reviews.status,
      createdAt: reviews.createdAt,
      productName: commerceOrderItems.productNameSnapshot,
    })
    .from(reviews)
    .innerJoin(commerceOrderItems, eq(commerceOrderItems.id, reviews.orderItemId))
    .orderBy(desc(reviews.createdAt))
    .limit(100);
}

const reviewModerationSchema = z.object({
  reviewId: z.string().uuid(),
  expectedStatus: z.enum(["pending", "approved", "rejected"]),
  status: z.enum(["pending", "approved", "rejected"]),
});

export async function moderateCommerceReviewAction(
  formData: FormData,
): Promise<ActionResult> {
  const session = await requireCapability("commerce.reviews.moderate");
  const parsed = reviewModerationSchema.safeParse({
    reviewId: formData.get("reviewId"),
    expectedStatus: formData.get("expectedStatus"),
    status: formData.get("status"),
  });
  if (!parsed.success) {
    return actionError("Review status was not updated.", zodFieldErrors(parsed.error));
  }

  await db.transaction(async (transaction) => {
    const [current] = await transaction
      .select({ status: reviews.status })
      .from(reviews)
      .where(eq(reviews.id, parsed.data.reviewId))
      .for("update")
      .limit(1);
    if (!current) throw new Error("Review was not found");
    if (current.status !== parsed.data.expectedStatus) {
      throw new Error("This review changed after the page loaded. Reload and try again.");
    }
    if (current.status === parsed.data.status) return;

    const moderated = parsed.data.status !== "pending";
    await transaction.update(reviews).set({
      status: parsed.data.status,
      moderatedBy: moderated ? session.user.id : null,
      moderatedAt: moderated ? new Date() : null,
    }).where(eq(reviews.id, parsed.data.reviewId));
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "commerce.review.moderated",
      targetType: "commerce_review",
      targetId: parsed.data.reviewId,
      metadata: safeAuditMetadata({
        from_status: current.status,
        to_status: parsed.data.status,
      }),
    });
  });

  revalidatePath("/commerce");
  revalidatePath("/commerce/reviews");
  revalidatePath("/products/[slug]", "page");
  return actionOk();
}

export async function listCommerceSupport() {
  await requireCapability("commerce.support.manage");
  const [inquiries, returns] = await Promise.all([
    db.select({
      id: commerceInquiries.id,
      kind: commerceInquiries.kind,
      status: commerceInquiries.status,
      name: commerceInquiries.name,
      email: commerceInquiries.email,
      businessName: commerceInquiries.businessName,
      message: commerceInquiries.message,
      consentVersion: commerceInquiries.consentVersion,
      assignedTo: commerceInquiries.assignedTo,
      createdAt: commerceInquiries.createdAt,
      updatedAt: commerceInquiries.updatedAt,
      notificationStatus: inquiryNotificationOutbox.status,
      notificationAttemptCount: inquiryNotificationOutbox.attemptCount,
    }).from(commerceInquiries)
      .leftJoin(inquiryNotificationOutbox, eq(inquiryNotificationOutbox.inquiryId, commerceInquiries.id))
      .orderBy(desc(commerceInquiries.createdAt)).limit(100),
    db.select({
      id: commerceReturns.id,
      orderId: commerceReturns.orderId,
      orderNumber: commerceOrders.orderNumber,
      status: commerceReturns.status,
      reason: commerceReturns.reason,
      customerNotes: commerceReturns.customerNotes,
      resolutionNotes: commerceReturns.resolutionNotes,
      requestedAt: commerceReturns.requestedAt,
      resolvedAt: commerceReturns.resolvedAt,
    }).from(commerceReturns)
      .innerJoin(commerceOrders, eq(commerceOrders.id, commerceReturns.orderId))
      .orderBy(desc(commerceReturns.requestedAt)).limit(100),
  ]);
  const returnItems = returns.length === 0 ? [] : await db.select({
    returnId: commerceReturnItems.returnId,
    orderItemId: commerceReturnItems.orderItemId,
    productName: commerceOrderItems.productNameSnapshot,
    sizeMl: commerceOrderItems.sizeMlSnapshot,
    quantity: commerceReturnItems.quantity,
  }).from(commerceReturnItems)
    .innerJoin(commerceOrderItems, eq(commerceOrderItems.id, commerceReturnItems.orderItemId))
    .where(inArray(commerceReturnItems.returnId, returns.map((row) => row.id)))
    .orderBy(commerceOrderItems.createdAt, commerceOrderItems.id);
  return {
    inquiries,
    returns: returns.map((row) => ({
      ...row,
      items: returnItems.filter((item) => item.returnId === row.id),
    })),
  };
}

export async function updateCommerceReturnStatusAction(
  formData: FormData,
): Promise<ActionResult> {
  const session = await requireCapability("commerce.support.manage");
  const parsed = returnStatusSchema.safeParse(readReturnStatusForm(formData));
  if (!parsed.success) {
    return actionError("Return status was not updated.", zodFieldErrors(parsed.error));
  }

  const result = await runCommerceChange(() => updateReturnStatus(parsed.data, session.user.id));
  if (!result.ok) return result;
  revalidatePath("/commerce/support");
  revalidateOrderScreens();
  if (parsed.data.status === "received") revalidateStockScreens();
  return result;
}

const inquiryStatusSchema = z.object({
  inquiryId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  status: z.enum(["new", "in_progress", "resolved", "archived"]),
});

const inquiryStatusTransitions = {
  new: ["new", "in_progress", "resolved", "archived"],
  in_progress: ["new", "in_progress", "resolved", "archived"],
  resolved: ["in_progress", "resolved", "archived"],
  archived: ["archived"],
} as const;

export async function updateInquiryStatusAction(
  formData: FormData,
): Promise<ActionResult> {
  const session = await requireCapability("commerce.support.manage");
  const parsed = inquiryStatusSchema.safeParse({
    inquiryId: formData.get("inquiryId"),
    expectedUpdatedAt: formData.get("expectedUpdatedAt"),
    status: formData.get("status"),
  });
  if (!parsed.success) {
    return actionError("Inquiry status was not updated.", zodFieldErrors(parsed.error));
  }

  await db.transaction(async (transaction) => {
    const [inquiry] = await transaction
      .select({
        id: commerceInquiries.id,
        kind: commerceInquiries.kind,
        status: commerceInquiries.status,
        assignedTo: commerceInquiries.assignedTo,
        updatedAt: commerceInquiries.updatedAt,
      })
      .from(commerceInquiries)
      .where(eq(commerceInquiries.id, parsed.data.inquiryId))
      .for("update")
      .limit(1);
    if (!inquiry) throw new Error("Inquiry was not found");
    if (inquiry.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt) {
      throw new Error("This inquiry changed after the page loaded. Reload and try again.");
    }
    if (!inquiryStatusTransitions[inquiry.status].includes(parsed.data.status as never)) {
      throw new Error("Inquiry status cannot move from its current state");
    }

    const updatedAt = new Date();
    const assignedTo = parsed.data.status === "new"
      ? null
      : inquiry.assignedTo ?? session.user.id;
    await transaction
      .update(commerceInquiries)
      .set({ status: parsed.data.status, assignedTo, updatedAt })
      .where(eq(commerceInquiries.id, inquiry.id));
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "commerce.inquiry.status_updated",
      targetType: "commerce_inquiry",
      targetId: inquiry.id,
      metadata: safeAuditMetadata({
        inquiry_kind: inquiry.kind,
        from_status: inquiry.status,
        to_status: parsed.data.status,
      }),
    });
  });

  revalidatePath("/commerce");
  revalidatePath("/commerce/support");
  return actionOk();
}

export async function listCommercePromotions() {
  await requireCapability("commerce.promotions.manage");
  return db.select().from(promotions).orderBy(desc(promotions.createdAt)).limit(100);
}

export async function getCommerceSettings() {
  await requireCapability("commerce.release-gates.manage");
  const [row] = await db
    .select()
    .from(commerceSettings)
    .where(eq(commerceSettings.id, "primary"))
    .limit(1);
  return row ?? null;
}

export async function listShippingServiceability(pinPrefix?: string) {
  await requireCapability("commerce.release-gates.manage");
  return readServiceabilityPage(pinPrefix);
}

export async function updateShippingServiceabilityAction(
  formData: FormData,
): Promise<ActionResult> {
  const session = await requireCapability("commerce.release-gates.manage");
  const parsed = shippingServiceabilityFormSchema.safeParse(readShippingServiceabilityForm(formData));
  if (!parsed.success) {
    return actionError("Delivery serviceability was not saved.", zodFieldErrors(parsed.error));
  }
  try {
    await applyServiceabilityUpdate(parsed.data, session.user.id);
  } catch (error) {
    if (!(error instanceof ServiceabilityUpdateError)) throw error;
    return actionError(error.message, error.fieldErrors);
  }
  revalidatePath("/commerce/settings");
  return actionOk();
}

const serviceabilityImportSchema = z.object({
  csv: z.string().min(1).max(SERVICEABILITY_IMPORT_MAX_CHARACTERS),
  confirmedDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

function readServiceabilityImportForm(formData: FormData) {
  return {
    csv: String(formData.get("csv") ?? ""),
    confirmedDigest: String(formData.get("confirmedDigest") ?? "") || undefined,
  };
}

export type ServiceabilityImportPreview = Readonly<{
  fileError: string | null;
  rowCount: number;
  insertCount: number;
  updateCount: number;
  errorCount: number;
  errors: readonly ServiceabilityImportRowError[];
  sample: readonly ServiceabilityRow[];
  digest: string;
}>;

/** Checks a pasted or uploaded CSV and reports what an import would do. Writes nothing. */
export async function previewShippingServiceabilityImportAction(
  formData: FormData,
): Promise<ActionResult<ServiceabilityImportPreview>> {
  await requireCapability("commerce.release-gates.manage");
  const parsed = serviceabilityImportSchema.safeParse(readServiceabilityImportForm(formData));
  if (!parsed.success) {
    return actionError("Paste or upload a CSV of at most 512 KB.", zodFieldErrors(parsed.error));
  }
  const checked = validateServiceabilityImport(parsed.data.csv);
  const counts = checked.fileError || checked.errors.length > 0
    ? { inserted: 0, updated: 0 }
    : await countServiceabilityImport(checked.rows);
  return actionOk({
    fileError: checked.fileError,
    rowCount: checked.rows.length,
    insertCount: counts.inserted,
    updateCount: counts.updated,
    errorCount: checked.errors.length,
    errors: checked.errors.slice(0, SERVICEABILITY_IMPORT_ERROR_LIMIT),
    sample: checked.rows.slice(0, 20),
    digest: checked.digest,
  });
}

/**
 * Imports a previewed CSV in one transaction. The file is validated again on
 * the server and must match the previewed digest; any row error refuses the
 * whole import.
 */
export async function importShippingServiceabilityAction(
  formData: FormData,
): Promise<ActionResult<ServiceabilityImportCounts>> {
  const session = await requireCapability("commerce.release-gates.manage");
  const parsed = serviceabilityImportSchema.safeParse(readServiceabilityImportForm(formData));
  if (!parsed.success || !parsed.data.confirmedDigest) {
    return actionError("Preview the file before importing it.");
  }
  const checked = validateServiceabilityImport(parsed.data.csv);
  if (checked.fileError || checked.errors.length > 0) {
    return actionError("The file has errors. Fix them, then preview it again.");
  }
  if (checked.digest !== parsed.data.confirmedDigest) {
    return actionError("The file changed after the preview. Preview it again before importing.");
  }
  const counts = await applyServiceabilityImport(checked.rows, checked.digest, session.user.id);
  revalidatePath("/commerce/settings");
  return actionOk(counts);
}

const settingsSchema = z
  .object({
    flatShippingAmountMinor: z.number().int().nonnegative(),
    freeShippingThresholdMinor: z.number().int().nonnegative().nullable(),
    taxTreatment: z.enum(checkoutTaxTreatments),
    taxPolicyApproved: z.boolean(),
    taxApprovalReference: z.string().trim().max(240),
    catalogLegalApproved: z.boolean(),
    legalApprovalReference: z.string().trim().max(240),
    supportChannel: z.string().trim().min(3).max(500),
    supportOperationsApproved: z.boolean(),
    shippingPolicyApproved: z.boolean(),
    returnsPolicyApproved: z.boolean(),
    cancellationPolicyApproved: z.boolean(),
    checkoutEnabled: z.boolean(),
  })
  .superRefine((value, context) => {
    if (
      value.checkoutEnabled &&
      (!value.shippingPolicyApproved ||
        !value.returnsPolicyApproved ||
        !value.cancellationPolicyApproved ||
        !value.taxPolicyApproved ||
        !value.catalogLegalApproved ||
        !value.supportOperationsApproved ||
        value.taxApprovalReference.length < 3 ||
        value.legalApprovalReference.length < 3 ||
        value.flatShippingAmountMinor !== 9_900 ||
        value.freeShippingThresholdMinor !== 99_900 ||
        value.supportChannel.toLowerCase() !== "support@perfumeaura.com")
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["checkoutEnabled"],
        message: "Checkout requires every approval plus the locked INR 99/999 shipping and support@perfumeaura.com policy.",
      });
    }
  });

function parseRupees(value: FormDataEntryValue | null, optional = false): number | null {
  const raw = String(value ?? "").trim();
  if (optional && raw === "") return null;
  const rupees = Number(raw);
  if (!Number.isFinite(rupees)) return Number.NaN;
  return Math.round(rupees * 100);
}

export async function updateCommerceSettingsAction(
  formData: FormData,
): Promise<ActionResult<{ checkoutEnabled: boolean }>> {
  const session = await requireCapability("commerce.release-gates.manage");
  const parsed = settingsSchema.safeParse({
    flatShippingAmountMinor: parseRupees(formData.get("flatShippingAmount")),
    freeShippingThresholdMinor: parseRupees(formData.get("freeShippingThreshold"), true),
    taxTreatment: formData.get("taxTreatment"),
    taxPolicyApproved: formData.get("taxPolicyApproved") === "on",
    taxApprovalReference: formData.get("taxApprovalReference"),
    catalogLegalApproved: formData.get("catalogLegalApproved") === "on",
    legalApprovalReference: formData.get("legalApprovalReference"),
    supportChannel: formData.get("supportChannel"),
    supportOperationsApproved: formData.get("supportOperationsApproved") === "on",
    shippingPolicyApproved: formData.get("shippingPolicyApproved") === "on",
    returnsPolicyApproved: formData.get("returnsPolicyApproved") === "on",
    cancellationPolicyApproved: formData.get("cancellationPolicyApproved") === "on",
    checkoutEnabled: formData.get("checkoutEnabled") === "on",
  });

  if (!parsed.success) {
    return actionError("Commerce settings were not saved.", zodFieldErrors(parsed.error));
  }

  const outcome = await runCommerceChangeFor(() => db.transaction(async (transaction) => {
    const [current] = await transaction
      .select({ checkoutEnabled: commerceSettings.checkoutEnabled })
      .from(commerceSettings)
      .where(eq(commerceSettings.id, "primary"))
      .for("update")
      .limit(1);
    if (parsed.data.checkoutEnabled) {
      const [catalogReadiness] = await transaction.select({
        total: sql<number>`count(distinct ${products.id})::int`,
      }).from(products)
        .innerJoin(productPublications, eq(productPublications.productId, products.id))
        .innerJoin(productVariants, and(
          eq(productVariants.productId, products.id),
          eq(productVariants.status, "active"),
          sql`${productVariants.costCents} > 0`,
          sql`${availableToOrder(productVariants.id)} > 0`,
        ))
        .innerJoin(variantPrices, and(
          eq(variantPrices.variantId, productVariants.id),
          eq(variantPrices.active, true),
          sql`${variantPrices.approvedAt} IS NOT NULL`,
          sql`${variantPrices.approvalReference} IS NOT NULL`,
          sql`${variantPrices.amountMinor} > 0`,
        ))
        .innerJoin(productMedia, and(
          eq(productMedia.productId, products.id),
          eq(productMedia.kind, "pack"),
          eq(productMedia.position, 0),
          sql`${productMedia.approvedAt} IS NOT NULL`,
          sql`${productMedia.approvalReference} IS NOT NULL`,
        ))
        .where(and(
          eq(products.status, "active"),
          eq(productPublications.status, "published"),
          sql`${productPublications.legalApprovedAt} IS NOT NULL`,
          sql`${productPublications.legalApprovalReference} IS NOT NULL`,
          sql`${productPublications.contentApprovedAt} IS NOT NULL`,
          sql`${productPublications.contentApprovalReference} IS NOT NULL`,
          sql`${productPublications.mediaApprovedAt} IS NOT NULL`,
          sql`${productPublications.mediaApprovalReference} IS NOT NULL`,
        ));
      const [deliveryReadiness] = await transaction.select({ total: count(shippingServiceability.postalCode) })
        .from(shippingServiceability)
        .where(deliverableServiceabilityCondition());
      if (Number(catalogReadiness?.total ?? 0) < 1 || Number(deliveryReadiness?.total ?? 0) < 1) {
        throw new CommerceRefusal("Checkout needs one published, approved product in stock and one active Telangana PIN code.", ["checkoutEnabled"]);
      }
    }
    const [updated] = await transaction
      .insert(commerceSettings)
      .values({
        id: "primary",
        currency: "INR",
        ...parsed.data,
        updatedBy: session.user.id,
      })
      .onConflictDoUpdate({
        target: commerceSettings.id,
        set: { ...parsed.data, updatedBy: session.user.id, updatedAt: new Date() },
      })
      .returning({ checkoutEnabled: commerceSettings.checkoutEnabled });
    await transaction.insert(opsAuditEvents).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "commerce.settings.updated",
      targetType: "commerce_settings",
      targetId: "primary",
      metadata: safeAuditMetadata({
        from_checkout_enabled: current?.checkoutEnabled ?? false,
        to_checkout_enabled: parsed.data.checkoutEnabled,
        tax_policy_approved: parsed.data.taxPolicyApproved,
        catalog_legal_approved: parsed.data.catalogLegalApproved,
        support_operations_approved: parsed.data.supportOperationsApproved,
        shipping_policy_approved: parsed.data.shippingPolicyApproved,
        returns_policy_approved: parsed.data.returnsPolicyApproved,
        cancellation_policy_approved: parsed.data.cancellationPolicyApproved,
      }),
    });
    return updated;
  }));
  if (!outcome.ok) return outcome;
  const saved = outcome.data;

  revalidatePath("/commerce");
  revalidatePath("/commerce/settings");
  return actionOk({ checkoutEnabled: saved?.checkoutEnabled ?? false });
}
