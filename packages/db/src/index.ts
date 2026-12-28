export { db, pool, type Database } from "./client";
export { resolveRuntimeDatabaseTlsOptions } from "./database-tls";

export * from "./schema";

export {
  indianStateCodes,
  indianStateNames,
  indianStateOptions,
  resolveIndianState,
  type IndianStateCode,
} from "./indian-states";

export { emptyToNull } from "./text";

export {
  resolveDeliverableState,
  resolveServiceabilityCourier,
  serviceablePostalCodePattern,
  unknownStateMessage,
  validateServiceabilityRow,
  type ServiceabilityRow,
  type ServiceabilityRowInput,
  type ServiceabilityRowResult,
} from "./serviceability-rules";

export {
  checkoutTaxTreatments,
  isCheckoutTaxTreatment,
  type CheckoutTaxTreatment,
} from "./tax-treatment";

export {
  applyMovement,
  applyMovementInTransaction,
  InventoryError,
  type ApplyMovementInput,
  type ApplyMovementResult,
  type StockMovementType,
} from "./inventory";

export {
  countOrderResends,
  ORDER_SENT_AGAIN_EVENT_TYPE,
  orderRoundSuffix,
  restockOrderItemsInTransaction,
  type RestockLine,
} from "./order-restock";

export {
  CASHFREE_REFUND_ID_MAX_LENGTH,
  CASHFREE_REFUND_NOTE_MAX_LENGTH,
  CASHFREE_REFUND_STATUSES,
  cashfreeRefundReference,
  isCashfreeRefundOpen,
  type CashfreeRefundStatus,
} from "./refund-reference";

export {
  DomainError,
  domainErrorCodes,
  type DomainErrorCode,
} from "./domain-errors";

export {
  runDomainTransaction,
  domainTransactionConfig,
  retryableTransactionSqlStates,
  MAX_TRANSACTION_ATTEMPTS,
  postgresSqlState,
  postgresConstraint,
  isUniqueViolation,
  type DbTransaction,
} from "./transactions";

export {
  BUSINESS_TIMEZONE,
  DEFAULT_BUSINESS_TIMEZONE,
  validateBusinessTimeZone,
  businessDateAt,
  businessYearAt,
  zonedDateTimeToInstant,
  parseBusinessDateTime,
  businessPeriodBounds,
  businessMonthBounds,
} from "./business-time";

export { allocateDocumentNumberInTransaction } from "./document-numbers";

export {
  createProductWithInitialVariant,
  createProductVariant,
  updateProduct,
  updateProductVariant,
  updateVariantPrice,
  archiveProduct,
  reactivateProduct,
  archiveProductVariant,
  reactivateProductVariant,
  type CreateProductWithInitialVariantInput,
  type UpdateProductInput,
  type UpdateProductVariantInput,
  type UpdateVariantPriceInput,
  type ProductLifecycleInput,
  type VariantLifecycleInput,
} from "./product-workflows";

export {
  createInvoiceDraft,
  addInvoiceLine,
  removeInvoiceLine,
  recalculateInvoiceTotalsInTransaction,
  issueInvoice,
  voidInvoice,
  fulfillInvoice,
} from "./invoice-workflows";

export {
  recordPayment,
  recordRemainingInvoiceBalance,
  type PaymentMethod,
  type RecordPaymentInput,
  type PaymentOperationResult,
} from "./payment-workflows";

export {
  getFinanceSnapshot,
  getReturnedBottles,
  getStockValue,
  type FinanceSnapshot,
  type ReturnedBottles,
  type StockValue,
} from "./finance-workflows";

export {
  getBottlesByChannel,
  getSalesByChannel,
  type BottlesByChannel,
  type ChannelSales,
  type SalesByChannel,
  type SalesPeriod,
} from "./sales-channels";

export {
  availableQuantity,
  canSell,
  quantityAfterDelta,
  resolveQuantityDelta,
  InventoryMathError,
  type MovementTypeForDelta,
  type ResolveDeltaInput,
} from "./inventory-math";

export {
  OIL_CONCENTRATION_PERCENT,
  ML_PER_KG_OIL_BOTTLE,
  MAX_OIL_RECEIPT_ML,
  bottlesFromOil,
  oilDaysLeft,
  oilMlForBottles,
  receiveOilMl,
  remainingOilAfterDelta,
  availableOilMl,
} from "./oil-math";

export {
  receiveOilLot,
  receiveOilLotInTransaction,
  consumeOilInTransaction,
  oilDemandForVariant,
  correctOil,
  correctOilInTransaction,
  type CorrectOilInput,
  type CorrectOilResult,
  type OilCorrectionKind,
  OilInventoryError,
  type ReceiveOilLotInput,
  type ReceiveOilLotResult,
  type OilDemand,
  type ConsumeOilInput,
  type ConsumeOilResult,
} from "./oil-inventory";

export {
  recipeForBottles,
  bottlesCanMake,
  type BottleRecipe,
  type CanMakeInput,
  type CanMakeResult,
} from "./production-math";

export {
  createProductSeries,
  updateProductSeries,
  upsertSeriesSize,
  createSeriesProduct,
  assignProductSeries,
  createSupplyItem,
  updateSupplyItem,
  receiveSupply,
  adjustSupply,
  makeBottlesInTransaction,
  fillBottlesAhead,
  loadBottleMaterialCosts,
  loadVariantCapacity,
  type BottleMaterialCost,
  type VariantCapacity,
  type SupplyKind,
  type ProductSeriesInput,
  type SeriesSizeInput,
  type SeriesProductVariantInput,
  type CreateSeriesProductInput,
  type SupplyItemInput,
  type SupplyMovementResult,
  type MakeBottlesLine,
  type MakeBottlesInput,
  type MakeBottlesResult,
} from "./production";

export {
  createCustomer,
  CustomerPhoneTakenError,
  findCustomersByPhone,
  restoreCustomer,
  updateCustomer,
  type CustomerPhoneMatch,
  type NewCustomerInput,
} from "./customer-workflows";

export {
  completeOpsSale,
  type SaleCustomerInput,
  type SaleLineInput,
  type SalePaymentInput,
  type CompleteOpsSaleInput,
  type CompleteOpsSaleResult,
} from "./sale-workflows";

export {
  receiveInvoiceLineReturn,
  type ReceiveInvoiceLineReturnInput,
  type ReceiveInvoiceLineReturnResult,
} from "./return-workflows";

export {
  lineTotalCents,
  invoiceSubtotalCents,
  invoiceBalanceCents,
  remainingToFulfill,
} from "./invoice-math";

export {
  sumPaymentCents,
  wouldOverpay,
  remainingBalanceCents,
  isFullyPaid,
} from "./payment-math";

export {
  seedMainLocation,
  runSeed,
  MAIN_LOCATION_CODE,
  MAIN_LOCATION_NAME,
} from "./seed";

export {
  availableToOrder,
  normalizeReservationItems,
  reserveCheckoutStock,
  releaseCheckoutReservations,
  consumeCheckoutReservations,
  expireAbandonedCheckouts,
  type ReservationItemInput,
  type ReservationResult,
} from "./commerce-reservations";

export {
  commerceInvoiceTransitions,
  linkCommerceOrderInvoice,
  type CommerceInvoiceTransition,
  type LinkCommerceOrderInvoiceInput,
} from "./commerce-invoice-link";

export {
  evaluateCurrencyMigration,
  type CurrencyAuditSnapshot,
  type CurrencyMigrationAuditReport,
} from "./currency-migration-audit";

/**
 * Official monorepo pattern: apps import operators only from `@perfume-aura/db`
 * (this package’s drizzle-orm instance). Never `import { eq } from "drizzle-orm"`
 * in apps — that creates dual-package type conflicts under pnpm.
 *
 * Export only operators the monorepo currently uses. When a new query needs
 * another operator, add it here and import from `@perfume-aura/db`.
 */
export {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
