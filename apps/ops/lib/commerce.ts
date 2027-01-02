"use server";

import { randomUUID } from "node:crypto";

import {
  commerceInquiries,
  commerceSettings,
  availableToOrder,
  checkoutTaxTreatments,
  db,
  desc,
  eq,
  opsAuditEvents,
  productPublications,
  productMedia,
  productVariants,
  products,
  promotions,
  reviews,
  sql,
  updateVariantPrice,
  variantPrices,
  type ServiceabilityRow,
} from "@perfume-aura/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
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
  readOrderStageCount,
  readRefundsDueCount,
  type CommerceOrderRow,
} from "@/lib/commerce-order-list";
import { orderResendSchema, readOrderResendForm, sendOrderAgain } from "@/lib/commerce-order-resend";
import {
  prepareRefund,
  prepareRefundResend,
  readRefundRequestForm,
  REFUND_FAILED_MESSAGE,
  REFUND_UNKNOWN_MESSAGE,
  refundRequestSchema,
  refundResendSchema,
  sendRefund,
  readRefundOutcome,
  type RefundOutcome,
} from "@/lib/commerce-refunds";
import {
  findPublicationBlockers,
  placeInSeriesCollection,
  productPhotoSchema,
  readableField,
  setProductPhoto,
  takenAddressRefusal,
  uploadedPhotoSchema,
  uploadProductPhoto,
} from "@/lib/commerce-catalog";
import { CommerceRefusal, runCommerceChange, runCommerceChangeFor } from "@/lib/commerce-refusal";
import { formatInr, rupeesToPaise } from "@/lib/money";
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
import { CHECKOUT_POLICY, readCheckoutReadiness } from "@/lib/commerce-checkout-gates";
import { NO_SAVED_SETTINGS, saveCommerceSettings } from "@/lib/commerce-settings";
import {
  parseMessageStatus,
  parseReturnFilter,
  parseReviewStatus,
  readMessageCount,
  readMessages,
  readReturnCount,
  readReturns,
  readReviewCount,
  readReviews,
  type CustomerMessage,
  type CustomerReturn,
  type CustomerReview,
} from "@/lib/commerce-inbox";
import {
  parseWebsiteState,
  readWebsitePerfumes,
  readWebsiteState,
  readWebsiteStateCounts,
  type WebsitePerfumeRow,
  type WebsiteStateCode,
} from "@/lib/commerce-website-state";
import { cleanSearch } from "@/lib/commerce-search";
import { savePrivateSearch } from "@/lib/private-search";
import { hasOpsCapability } from "@/lib/ops-access";
import { paginationHref, parsePage, type PaginatedResult } from "@/lib/pagination";
import { parseSort } from "@/lib/table-sort";
import {
  SERVICEABILITY_IMPORT_ERROR_LIMIT,
  SERVICEABILITY_IMPORT_MAX_CHARACTERS,
  validateServiceabilityImport,
  type ServiceabilityImportRowError,
} from "@/lib/serviceability-import";
import { safeAuditMetadata } from "@/lib/ops-audit";
import { requireCapability } from "@/lib/session";
import { revalidateStockPages } from "@/lib/stock-revalidation";

export type CommerceOverview = {
  toPack: number;
  onTheWay: number;
  deliveryProblems: number;
  waitingForPayment: number;
  /** Null when the viewer may not open the list behind the number. */
  refundsDue: number | null;
  newMessages: number | null;
  openReturns: number | null;
  pendingReviews: number | null;
  perfumes: Readonly<Record<WebsiteStateCode, number>> | null;
  isCheckoutOn: boolean | null;
};

/** Every count shares its condition with the list its tile opens. */
export async function getCommerceOverview(): Promise<CommerceOverview> {
  const { role } = (await requireCapability("commerce.view")).user;
  const canSupport = hasOpsCapability(role, "commerce.support.manage");
  const [
    toPack, onTheWay, deliveryProblems, waitingForPayment, refundsDue,
    newMessages, openReturns, pendingReviews, perfumes, settings,
  ] = await Promise.all([
    readOrderStageCount("to_pack"),
    readOrderStageCount("with_courier"),
    readOrderStageCount("delivery_problem"),
    readOrderStageCount("awaiting_payment"),
    hasOpsCapability(role, "commerce.refunds.manage") ? readRefundsDueCount() : null,
    canSupport ? readMessageCount("new") : null,
    canSupport ? readReturnCount("open") : null,
    hasOpsCapability(role, "commerce.reviews.moderate") ? readReviewCount("pending") : null,
    hasOpsCapability(role, "catalog.manage-commercials") ? readWebsiteStateCounts() : null,
    hasOpsCapability(role, "commerce.release-gates.manage")
      ? db.select({ isOn: commerceSettings.checkoutEnabled }).from(commerceSettings).where(eq(commerceSettings.id, "primary")).limit(1)
      : null,
  ]);
  return {
    toPack, onTheWay, deliveryProblems, waitingForPayment, refundsDue,
    newMessages, openReturns, pendingReviews, perfumes,
    isCheckoutOn: settings && (settings[0]?.isOn ?? false),
  };
}

export async function listWebsitePerfumes(
  filters: Readonly<{ search?: string; state?: string; page?: string }> = {},
): Promise<PaginatedResult<WebsitePerfumeRow>> {
  await requireCapability("catalog.manage-commercials");
  return readWebsitePerfumes({
    search: cleanSearch(filters.search),
    state: parseWebsiteState(filters.state),
    page: parsePage(filters.page),
  });
}

export async function getCommerceCatalogProduct(productId: string) {
  await requireCapability("catalog.manage-commercials");
  if (!z.uuid().safeParse(productId).success) return null;
  const [product] = await db
    .select({
      productId: products.id,
      internalName: products.name,
      internalSlug: products.slug,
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
  const [variants, media, website] = await Promise.all([
    db
      .select({
        id: productVariants.id,
        sizeMl: productVariants.sizeMl,
        status: productVariants.status,
        quantityOnHand: productVariants.quantityOnHand,
        qtyReserved: productVariants.qtyReserved,
        /** What the website would let customers order now. */
        canOrder: sql<number>`${availableToOrder(productVariants.id)}::int`,
        version: productVariants.version,
        retailCents: productVariants.retailCents,
        priceActive: variantPrices.active,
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
      .where(eq(productMedia.productId, productId))
      .orderBy(productMedia.position, productMedia.id),
    readWebsiteState(productId),
  ]);
  return { product, variants, media, website };
}

const catalogVariantPriceSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  // Number("") is 0, a real version and a real price, so an empty field is refused.
  expectedVersion: z.string().regex(/^\d+$/).transform(Number),
  amount: z.string().trim().min(1, "Enter a price.").transform(Number)
    .pipe(z.number("Enter a price.").min(0, "The price cannot be below ₹0.")),
  active: z.boolean(),
});

export async function updateCatalogVariantPriceAction(
  formData: FormData,
): Promise<ActionResult<{ amountMinor: number; version: number }>> {
  const session = await requireCapability("catalog.manage-commercials");
  const parsed = catalogVariantPriceSchema.safeParse({
    productId: formData.get("productId"),
    variantId: formData.get("variantId"),
    expectedVersion: formData.get("expectedVersion"),
    amount: formData.get("amount"),
    active: formData.get("active") === "on",
  });
  if (!parsed.success) return actionError("Price was not saved.", zodFieldErrors(parsed.error));

  const { productId, variantId, expectedVersion, active } = parsed.data;
  const amountMinor = rupeesToPaise(parsed.data.amount);
  const outcome = await runCommerceChangeFor(() => updateVariantPrice({
    actorUserId: session.user.id, productId, variantId, expectedVersion, retailCents: amountMinor, active,
  }));
  if (!outcome.ok) return outcome;
  for (const path of ["/commerce/catalog", `/commerce/catalog/${productId}`, "/products", `/products/${productId}`, "/finance", "/invoices", "/sales/new"]) {
    revalidatePath(path);
  }
  return actionOk({ amountMinor, version: outcome.data.version });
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

export async function uploadProductPhotoAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("catalog.manage-commercials");
  const parsed = uploadedPhotoSchema.safeParse({
    productId: formData.get("productId"), photo: formData.get("photo"), altText: formData.get("altText"),
  });
  if (!parsed.success) return actionError("The photo was not saved.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => uploadProductPhoto(parsed.data, session.user.id));
  if (result.ok) revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  return result;
}

const catalogMediaSchema = z.object({
  productId: z.string().uuid(),
  mediaId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  altText: z.string().trim().min(5, "Describe the photo in a few words.").max(500, "Use at most 500 letters."),
  position: z.number().int().nonnegative(),
  approved: z.boolean(),
  approvalReference: z.string().trim().max(240).optional(),
}).superRefine((value, context) => {
  if (value.approved && (!value.approvalReference || value.approvalReference.length < 3)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["approvalReference"], message: "Say who approved it, or where that is written." });
  }
});

export async function updateCatalogMediaAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("catalog.manage-commercials");
  const parsed = catalogMediaSchema.safeParse({
    productId: formData.get("productId"), mediaId: formData.get("mediaId"), expectedUpdatedAt: formData.get("expectedUpdatedAt"),
    altText: formData.get("altText"), position: Number(formData.get("position")),
    approved: formData.get("approved") === "on", approvalReference: formData.get("approvalReference"),
  });
  if (!parsed.success) return actionError("The photo was not saved.", zodFieldErrors(parsed.error));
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
    return actionError("You changed an approved photo. Untick “Photo approved” and save. Then check it and approve it again.");
  }
  revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  return actionOk();
}

const catalogPublicationSchema = z.object({
  productId: z.string().uuid(),
  expectedUpdatedAt: z.union([z.literal("missing"), z.string().datetime({ offset: true })]),
  publicName: z.string().trim().min(2, "Write at least 2 letters.").max(200, "Use at most 200 letters."),
  publicSlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use small letters, numbers and dashes, such as azure-tides.").max(220, "Use at most 220 letters."),
  scentFamily: z.string().trim().max(120, "Use at most 120 letters.").optional(),
  audience: z.string().trim().max(120, "Use at most 120 letters.").optional(),
  season: z.string().trim().max(160, "Use at most 160 letters.").optional(),
  concentration: z.string().trim().max(120, "Use at most 120 letters.").optional(),
  topNotes: z.string().trim().max(500, "Use at most 500 letters.").optional(),
  heartNotes: z.string().trim().max(500, "Use at most 500 letters.").optional(),
  baseNotes: z.string().trim().max(500, "Use at most 500 letters.").optional(),
  intensity: z.string().trim().max(120, "Use at most 120 letters.").optional(),
  occasion: z.string().trim().max(240, "Use at most 240 letters.").optional(),
  longevityGuidance: z.string().trim().max(500, "Use at most 500 letters.").optional(),
  sillage: z.string().trim().max(120, "Use at most 120 letters.").optional(),
  ingredients: z.string().trim().max(2_000, "Use at most 2,000 letters.").optional(),
  usageInstructions: z.string().trim().max(2_000, "Use at most 2,000 letters.").optional(),
  shortDescription: z.string().trim().min(10, "Write at least 10 letters.").max(500, "Use at most 500 letters."),
  longDescription: z.string().trim().min(20, "Write at least 20 letters.").max(5_000, "Use at most 5,000 letters."),
  seoTitle: z.string().trim().min(5, "Write at least 5 letters.").max(70, "Use at most 70 letters."),
  seoDescription: z.string().trim().min(20, "Write at least 20 letters.").max(170, "Use at most 170 letters."),
  status: z.enum(["draft", "blocked", "approved", "published", "withdrawn"]),
  featuredRank: z.number().int().nonnegative().nullable(),
  legalApproved: z.boolean(),
  legalApprovalReference: z.string().trim().max(240, "Use at most 240 letters.").optional(),
  contentApproved: z.boolean(),
  contentApprovalReference: z.string().trim().max(240, "Use at most 240 letters.").optional(),
  mediaApproved: z.boolean(),
  mediaApprovalReference: z.string().trim().max(240, "Use at most 240 letters.").optional(),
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
        message: "Say who approved it, or where that is written.",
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
        message: `Fill in ${missing.map(readableField).join(", ")} before you publish.`,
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
    return actionError("Nothing was saved. Fix the boxes marked in red.", zodFieldErrors(parsed.error));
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
      throw new CommerceRefusal("These website details changed after the page loaded. Reload and try again.");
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
        throw new CommerceRefusal("Tick all three approvals before you publish.");
      }
      const blockers = await findPublicationBlockers(transaction, product.id, reviewedContent, current?.status !== "published");
      if (blockers.length > 0) {
        throw new CommerceRefusal(`Not ready to publish: ${blockers.join("; ")}.`);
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
    try {
      await transaction
        .insert(productPublications)
        .values({ productId: product.id, ...values })
        .onConflictDoUpdate({ target: productPublications.productId, set: values });
    } catch (error) {
      throw takenAddressRefusal(error) ?? error;
    }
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
    return actionError("You changed the website text. Untick the name and text approvals, set the status to “Not on website” and save. Then read it again, approve it and publish.");
  }

  revalidatePath("/commerce/catalog");
  revalidatePath(`/commerce/catalog/${parsed.data.productId}`);
  revalidatePath(`/products/${parsed.data.productId}`);
  return actionOk();
}

export type { CommerceOrderRow } from "@/lib/commerce-order-list";

export async function listCommerceOrders(
  filters: Readonly<{ stage?: string; payment?: string; search?: string; sort?: string; page?: string }> = {},
): Promise<PaginatedResult<CommerceOrderRow>> {
  const session = await requireCapability("commerce.view");
  return readCommerceOrders({
    stage: parseOrderStage(filters.stage),
    payment: parseOrderPaymentFilter(filters.payment),
    search: filters.search,
    sort: parseSort("orders", filters.sort),
    page: parsePage(filters.page),
    canManagePayments: hasOpsCapability(session.user.role, "commerce.refunds.manage"),
  });
}

/** Keeps the search out of the address bar, then shows its first page. */
export async function searchOrdersAction(formData: FormData): Promise<void> {
  await requireCapability("commerce.view");
  const search = await savePrivateSearch("orders", formData);
  redirect(paginationHref("/commerce/orders", 1, {
    stage: parseOrderStage(String(formData.get("stage") ?? "")),
    payment: parseOrderPaymentFilter(String(formData.get("payment") ?? "")),
    sort: parseSort("orders", formData.get("sort")),
    search,
  }));
}

/** Paid orders waiting to be packed; staff see the count, not the payment. */
export async function countOrdersToPack(): Promise<number> {
  await requireCapability("commerce.view");
  return readOrdersToPackCount();
}

/** Parcels that could not be delivered, or are coming back and not received yet. */
export async function countDeliveryProblems(): Promise<number> {
  await requireCapability("commerce.view");
  return readOrderStageCount("delivery_problem");
}

/** Refunds somebody must send; null for viewers who cannot manage payments. */
export async function countRefundsDue(): Promise<number | null> {
  const session = await requireCapability("commerce.view");
  return hasOpsCapability(session.user.role, "commerce.refunds.manage") ? readRefundsDueCount() : null;
}

export type { CommerceOrderDetail } from "@/lib/commerce-order-detail";

export async function getCommerceOrderDetail(orderNumber: string): Promise<CommerceOrderDetail | null> {
  const session = await requireCapability("commerce.view");
  return readCommerceOrderDetail(orderNumber, {
    canManagePayments: hasOpsCapability(session.user.role, "commerce.refunds.manage"),
    canViewCost: hasOpsCapability(session.user.role, "stock.view-cost"),
  });
}

function revalidateOrderScreens() {
  revalidatePath("/commerce/orders");
  revalidatePath("/(dashboard)/commerce/orders/[orderNumber]", "page");
  revalidatePath("/commerce");
  revalidatePath("/dashboard");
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
  return refundResult(await sendRefund(refundId));
}

function refundResult(outcome: RefundOutcome): ActionResult {
  if (outcome === "failed") return actionError(REFUND_FAILED_MESSAGE);
  return outcome === "accepted" ? actionOk() : actionError(REFUND_UNKNOWN_MESSAGE);
}

export async function requestRefundAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.refunds.manage");
  const parsed = refundRequestSchema.safeParse(readRefundRequestForm(formData));
  if (!parsed.success) return actionError("Refund was not requested.", zodFieldErrors(parsed.error));

  let result: ActionResult = actionOk();
  const saved = await runCommerceChange(async () => {
    const refund = await prepareRefund(parsed.data, session.user.id);
    // A repeated submit sends nothing; it hears what became of the first one.
    result = refund.isRepeat
      ? refundResult(await readRefundOutcome(refund.refundId))
      : await sendRefundForForm(refund.refundId);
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
    revalidateStockPages();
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
    revalidateStockPages();
  }
  return result;
}

/** Sends a returned parcel's bottles to the customer again; the order goes back to be packed. */
export async function sendOrderAgainAction(formData: FormData): Promise<ActionResult> {
  const session = await requireCapability("commerce.shipments.update");
  const parsed = orderResendSchema.safeParse(readOrderResendForm(formData));
  if (!parsed.success) return actionError("The order was not sent again.", zodFieldErrors(parsed.error));

  const result = await runCommerceChange(() => sendOrderAgain(parsed.data, session.user.id));
  if (result.ok) {
    revalidateOrderScreens();
    revalidateStockPages();
  }
  return result;
}

export async function listCommerceReviews(
  filters: Readonly<{ status?: string; page?: string }> = {},
): Promise<PaginatedResult<CustomerReview>> {
  await requireCapability("commerce.reviews.moderate");
  return readReviews({ status: parseReviewStatus(filters.status), page: parsePage(filters.page) });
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
    return actionError("The review was not saved.", zodFieldErrors(parsed.error));
  }

  const result = await runCommerceChange(() => db.transaction(async (transaction) => {
    const [current] = await transaction
      .select({ status: reviews.status })
      .from(reviews)
      .where(eq(reviews.id, parsed.data.reviewId))
      .for("update")
      .limit(1);
    if (!current) throw new CommerceRefusal("This review was not found.");
    if (current.status !== parsed.data.expectedStatus) {
      throw new CommerceRefusal("This review changed after the page loaded. Reload and try again.");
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
  }));
  if (!result.ok) return result;

  revalidatePath("/commerce");
  revalidatePath("/commerce/reviews");
  return actionOk();
}

export async function listCustomerMessages(
  filters: Readonly<{ status?: string; page?: string }> = {},
): Promise<PaginatedResult<CustomerMessage>> {
  await requireCapability("commerce.support.manage");
  return readMessages({ status: parseMessageStatus(filters.status), page: parsePage(filters.page) });
}

export async function listCustomerReturns(
  filters: Readonly<{ status?: string; page?: string }> = {},
): Promise<PaginatedResult<CustomerReturn>> {
  await requireCapability("commerce.support.manage");
  return readReturns({ filter: parseReturnFilter(filters.status), page: parsePage(filters.page) });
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
  if (parsed.data.status === "received") revalidateStockPages();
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
    return actionError("The message was not saved.", zodFieldErrors(parsed.error));
  }

  const result = await runCommerceChange(() => db.transaction(async (transaction) => {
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
    if (!inquiry) throw new CommerceRefusal("This message was not found.");
    if (inquiry.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt) {
      throw new CommerceRefusal("This message changed after the page loaded. Reload and try again.");
    }
    if (!inquiryStatusTransitions[inquiry.status].includes(parsed.data.status as never)) {
      throw new CommerceRefusal("An archived message cannot be opened again.");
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
  }));
  if (!result.ok) return result;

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

/** Perfumes and PIN codes ready for the first order. */
export async function getCheckoutReadiness() {
  await requireCapability("commerce.release-gates.manage");
  return readCheckoutReadiness(db);
}

export async function listShippingServiceability(pinPrefix?: string, page?: string) {
  await requireCapability("commerce.release-gates.manage");
  return readServiceabilityPage(pinPrefix, parsePage(page));
}

export async function updateShippingServiceabilityAction(
  formData: FormData,
): Promise<ActionResult> {
  const session = await requireCapability("commerce.release-gates.manage");
  const parsed = shippingServiceabilityFormSchema.safeParse(readShippingServiceabilityForm(formData));
  if (!parsed.success) {
    return actionError("The PIN code was not saved.", zodFieldErrors(parsed.error));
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
    return actionError("Choose a file or paste a list of at most 512 KB.", zodFieldErrors(parsed.error));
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
    return actionError("Check the list before you import it.");
  }
  const checked = validateServiceabilityImport(parsed.data.csv);
  if (checked.fileError || checked.errors.length > 0) {
    return actionError("The list has problems. Fix them, then check it again.");
  }
  if (checked.digest !== parsed.data.confirmedDigest) {
    return actionError("The list changed after you checked it. Check it again before you import it.");
  }
  const counts = await applyServiceabilityImport(checked.rows, checked.digest, session.user.id);
  revalidatePath("/commerce/settings");
  return actionOk(counts);
}

const settingsSchema = z
  .object({
    expectedUpdatedAt: z.union([z.literal(NO_SAVED_SETTINGS), z.string().datetime({ offset: true })]),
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
        value.flatShippingAmountMinor !== CHECKOUT_POLICY.deliveryFeeMinor ||
        value.freeShippingThresholdMinor !== CHECKOUT_POLICY.freeDeliveryFromMinor ||
        value.supportChannel.toLowerCase() !== CHECKOUT_POLICY.supportEmail)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["checkoutEnabled"],
        message: `To turn checkout on, tick every approval, and use ${formatInr(CHECKOUT_POLICY.deliveryFeeMinor)} delivery, free delivery from ${formatInr(CHECKOUT_POLICY.freeDeliveryFromMinor)} and ${CHECKOUT_POLICY.supportEmail}.`,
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
    expectedUpdatedAt: formData.get("expectedUpdatedAt"),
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
    return actionError("Nothing was saved. Fix the boxes marked in red.", zodFieldErrors(parsed.error));
  }

  const { expectedUpdatedAt, ...rules } = parsed.data;
  const outcome = await runCommerceChangeFor(() =>
    saveCommerceSettings(rules, expectedUpdatedAt, session.user.id));
  if (!outcome.ok) return outcome;
  const saved = outcome.data;

  revalidatePath("/commerce");
  revalidatePath("/commerce/settings");
  return actionOk({ checkoutEnabled: saved.checkoutEnabled });
}
