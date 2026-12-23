import { z } from "zod";

/**
 * Variant money as major INR units in forms (rupees), converted to integer paise server-side.
 */
export const variantFormSchema = z.object({
  sku: z
    .string()
    .min(1, "Enter an item code")
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/, "Use letters, numbers, dots, dashes and underscores only"),
  barcode: z.string().max(64).optional(),
  sizeMl: z.number().int().positive("Size (ml) must be positive"),
  /** Major units (rupees), e.g. 4500.5 */
  cost: z.number("Enter a cost.").min(0, "Cost cannot be negative"),
  /** Major units (rupees) */
  retail: z.number("Enter a price.").min(0, "Price cannot be negative"),
  reorderLevel: z.number().int().min(0).default(0),
});

/** Create product with optional first variant (client sends parsed numbers). */
export const createProductSchema = z
  .object({
    name: z.string().min(1, "Name is required").max(200),
    brand: z.string().max(200).optional(),
    category: z.string().max(100).optional(),
    description: z.string().max(5000).optional(),
    withVariant: z.boolean().optional().default(true),
    sku: z.string().max(64).optional(),
    barcode: z.string().max(64).optional(),
    sizeMl: z.number().int().positive().optional(),
    cost: z.number().min(0).optional(),
    retail: z.number().min(0).optional(),
    reorderLevel: z.number().int().min(0).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.withVariant === false) return;

    if (!data.sku || data.sku.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter an item code for the first size",
        path: ["sku"],
      });
    } else if (!/^[A-Za-z0-9._-]+$/.test(data.sku)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Use letters, numbers, dots, dashes and underscores only",
        path: ["sku"],
      });
    }

    if (data.sizeMl === undefined || data.sizeMl <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Size (ml) is required",
        path: ["sizeMl"],
      });
    }
    if (data.cost === undefined || data.cost < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Cost is required",
        path: ["cost"],
      });
    }
    if (data.retail === undefined || data.retail < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Price is required",
        path: ["retail"],
      });
    }
  });

export const createVariantSchema = variantFormSchema.extend({
  productId: z.string().uuid(),
});

export const archiveProductSchema = z.object({
  productId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime(),
});

export const updateProductSchema = z.object({
  productId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime(),
  name: z.string().trim().min(1, "Name is required").max(200),
  brand: z.string().max(200).optional(),
  category: z.string().max(100).optional(),
  description: z.string().max(5000).optional(),
});

/** @alias Intentional distinct action name for the same lifecycle payload. */
export const reactivateProductSchema = archiveProductSchema;

export const updateVariantSchema = variantFormSchema.extend({
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
});

export const variantLifecycleSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
});

export const receiveStockSchema = z.object({
  idempotencyKey: z.string().uuid(),
  variantId: z.string().uuid("Choose a size"),
  quantity: z.number().int().positive("Enter 1 or more, in whole bottles"),
  note: z.string().max(1000).optional(),
});

/**
 * A count correction: what is on the shelf now, and the recorded amount the
 * person was looking at. The server works out the difference.
 */
const countCorrectionFields = {
  idempotencyKey: z.string().uuid(),
  countedQuantity: z
    .number()
    .int("Whole numbers only")
    .min(0, "The count cannot be below zero"),
  recordedQuantity: z.number().int().min(0),
  note: z.string().trim().min(1, "Say why the count changed").max(1000),
};
const countChanged = (value: {
  countedQuantity: number;
  recordedQuantity: number;
}) => value.countedQuantity !== value.recordedQuantity;
const countUnchangedIssue = {
  message: "This is already the recorded count",
  path: ["countedQuantity"],
};

export const adjustStockSchema = z
  .object({ ...countCorrectionFields, variantId: z.string().uuid("Pick a size") })
  .refine(countChanged, countUnchangedIssue);

export const damageStockSchema = z.object({
  idempotencyKey: z.string().uuid(),
  variantId: z.string().uuid("Pick a size"),
  quantity: z
    .number()
    .int("Whole numbers only")
    .positive("Enter how many bottles were damaged"),
  note: z.string().max(1000).optional(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type ReceiveStockInput = z.infer<typeof receiveStockSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
export type DamageStockInput = z.infer<typeof damageStockSchema>;

/* ─── Phase 2: customers & invoices ─── */

export const customerFormSchema = z.object({
  name: z.string().min(1, "Name is required").max(200),
  email: z
    .string()
    .email("Invalid email")
    .max(200)
    .optional()
    .or(z.literal("")),
  phone: z.string().max(40).optional(),
  addressLine: z.string().max(300).optional(),
  city: z.string().max(100).optional(),
  notes: z.string().max(5000).optional(),
});

export const createCustomerSchema = customerFormSchema.extend({
  /** True only after the person saw who has this number already. */
  allowSharedPhone: z.boolean().optional(),
});

export const customerPhoneSchema = z.string().max(40);

export const updateCustomerSchema = customerFormSchema.extend({
  customerId: z.string().uuid(),
});

export const archiveCustomerSchema = z.object({
  customerId: z.string().uuid(),
});

export const createInvoiceDraftSchema = z.object({
  customerId: z.string().uuid("Select a customer"),
  notes: z.string().max(5000).optional(),
});

export const invoiceLineSchema = z
  .object({
    invoiceId: z.string().uuid(),
    variantId: z.string().uuid().optional().or(z.literal("")),
    /** Empty for a bottle: the saved line takes the perfume, size and code. */
    description: z.string().max(500),
    quantity: z.number().int().positive("Quantity must be positive"),
    /** Major INR (rupees) */
    unitPrice: z.number().min(0, "Price cannot be negative"),
  })
  .refine((line) => Boolean(line.variantId || line.description.trim()), {
    path: ["description"],
    message: "Say what this item is",
  });

export const removeInvoiceLineSchema = z.object({
  lineId: z.string().uuid(),
  invoiceId: z.string().uuid(),
});

export const invoiceIdSchema = z.object({
  invoiceId: z.string().uuid(),
});

export const markInvoicePaidSchema = invoiceIdSchema.extend({
  idempotencyKey: z.string().uuid(),
  /** Stable UTC instant generated once per client request. */
  paidAt: z.string().datetime({ offset: true }),
});

export const fulfillInvoiceSchema = z.object({
  invoiceId: z.string().uuid(),
  /** If empty, fulfill all remaining variant lines. */
  lineIds: z.array(z.string().uuid()).optional(),
});

export const returnInvoiceLineSchema = z.object({
  invoiceId: z.string().uuid(),
  lineId: z.string().uuid(),
  quantity: z.number().int().positive("Return quantity must be positive"),
  reason: z.string().trim().min(3, "Add a return reason").max(500),
  idempotencyKey: z.string().uuid(),
});

export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type CreateInvoiceDraftInput = z.infer<typeof createInvoiceDraftSchema>;
export type InvoiceLineInput = z.infer<typeof invoiceLineSchema>;
export type FulfillInvoiceInput = z.infer<typeof fulfillInvoiceSchema>;

/* ─── Phase 3: payments ─── */

export const paymentMethodSchema = z.enum([
  "cash",
  "bank_transfer",
  "card",
  "other",
]);

export const recordPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  /** Stable across retries/double submissions; never generated server-side. */
  idempotencyKey: z.string().uuid(),
  /** Major INR (rupees) */
  amount: z.number().positive("Amount must be positive"),
  method: paymentMethodSchema.default("cash"),
  /** Stable ISO instant or datetime-local value, fixed for request retries. */
  paidAt: z.string().min(1, "Payment date/time is required"),
  reference: z.string().max(120).optional(),
  note: z.string().max(1000).optional(),
});

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

/* ─── Oil lots and guided sale ─── */

export const receiveOilSchema = z.object({
  idempotencyKey: z.string().uuid(),
  productId: z.string().uuid("Select a perfume"),
  bottles: z
    .number()
    .int("Whole bottles only")
    .positive("Enter how many bottles")
    .max(1000, "At most 1,000 bottles at a time"),
  /** Size of each; the domain also caps the total at 1,000 litres. */
  bottleMl: z
    .number()
    .int("Use whole ml")
    .positive("Enter the size of each bottle")
    .max(1_000_000, "At most 1,000 litres at a time"),
  supplierName: z.string().max(200).optional(),
  supplierReference: z.string().max(120).optional(),
  totalCost: z
    .number()
    .min(0, "Cost cannot be negative")
    .max(21_474_836.47, "Cost is too large")
    .optional(),
  receivedDate: z.iso.date().optional().or(z.literal("")),
  note: z.string().max(1000).optional(),
});

const oilMlSchema = z
  .number()
  .int("Use whole ml")
  .min(0, "Cannot be below zero")
  .max(1_000_000_000, "That is too much");

const correctOilFields = {
  idempotencyKey: z.string().uuid(),
  productId: z.string().uuid("Select a perfume"),
  note: z.string().max(500).optional(),
};

/** A count says what is there now; a spill or a test says what is gone. */
export const correctOilSchema = z.discriminatedUnion("kind", [
  z.object({
    ...correctOilFields,
    kind: z.literal("count"),
    amountMl: oilMlSchema,
    /** The amount on screen while counting. */
    recordedMl: oilMlSchema,
  }),
  z.object({
    ...correctOilFields,
    kind: z.enum(["spill", "test"]),
    amountMl: oilMlSchema.positive("Enter how much oil is gone"),
  }),
]);

export type CorrectOilFormInput = z.infer<typeof correctOilSchema>;

export const saleLineInputSchema = z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().positive("Quantity must be positive"),
  /** Major INR rupees; omitted uses the SKU retail price. */
  unitPrice: z.number().min(0).optional(),
});

export const completeSaleSchema = z
  .object({
    idempotencyKey: z.string().uuid(),
    customerId: z.string().uuid().optional().or(z.literal("")),
    name: z.string().max(200).optional(),
    email: z.string().email("Invalid email").max(200).optional().or(z.literal("")),
    phone: z.string().max(40).optional(),
    addressLine: z.string().max(300).optional(),
    city: z.string().max(100).optional(),
    customerNotes: z.string().max(5000).optional(),
    /** True only after the person saw who has this number already. */
    allowSharedPhone: z.boolean().optional(),
    notes: z.string().max(5000).optional(),
    lines: z.array(saleLineInputSchema).min(1, "Add at least one product"),
    paymentAmount: z.number().min(0).optional(),
    paymentMethod: paymentMethodSchema.optional(),
    paymentReference: z.string().max(120).optional(),
    paymentNote: z.string().max(1000).optional(),
    paymentIdempotencyKey: z.string().uuid().optional(),
    paidAt: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.customerId && !data.name?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Enter a customer name or pick an existing customer",
      });
    }
    if (data.paymentAmount && data.paymentAmount > 0) {
      if (!data.paymentIdempotencyKey) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentIdempotencyKey"],
          message: "Payment key is required",
        });
      }
      if (!data.paidAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paidAt"],
          message: "Payment time is required",
        });
      }
    }
  });

export type ReceiveOilInput = z.infer<typeof receiveOilSchema>;
export type CompleteSaleInput = z.infer<typeof completeSaleSchema>;

/* ─── Series, packaging and the base mixture ─── */

const seriesFieldsSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  oilConcentrationPercent: z
    .number()
    .int("Use a whole percent")
    .min(1, "At least 1%")
    .max(100, "At most 100%"),
  oilReorderLevelMl: z.number().int("Whole ml only").min(0, "Cannot be negative"),
});

export const createSeriesSchema = seriesFieldsSchema.extend({
  slug: z
    .string()
    .trim()
    .min(1, "Slug is required")
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and dashes"),
});

export const updateSeriesSchema = seriesFieldsSchema.extend({
  seriesId: z.string().uuid(),
  status: z.enum(["active", "archived"]),
});

export const seriesSizeSchema = z.object({
  seriesId: z.string().uuid(),
  sizeMl: z.number().int("Whole ml only").min(1, "Size is required").max(1000),
  /** Major INR (rupees) */
  defaultRetail: z.number().min(0, "Price cannot be negative"),
  bottleSupplyId: z.string().uuid().optional().or(z.literal("")),
  boxSupplyId: z.string().uuid().optional().or(z.literal("")),
  isActive: z.boolean().default(true),
});

export const supplyKindSchema = z.enum(["bottle", "box", "base"]);

export const createSupplySchema = z.object({
  kind: supplyKindSchema,
  name: z.string().trim().min(1, "Name is required").max(120),
  sizeMl: z.number().int("Whole ml only").positive().optional(),
  reorderLevel: z.number().int("Whole numbers only").min(0, "Cannot be negative"),
});

export const updateSupplySchema = z.object({
  supplyId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
  name: z.string().trim().min(1, "Name is required").max(120),
  sizeMl: z.number().int("Whole ml only").positive().optional(),
  reorderLevel: z.number().int("Whole numbers only").min(0, "Cannot be negative"),
  status: z.enum(["active", "archived"]),
});

export const receiveSupplySchema = z.object({
  idempotencyKey: z.string().uuid(),
  supplyId: z.string().uuid("Choose an item"),
  quantity: z.number().int("Whole numbers only").positive("Quantity must be positive"),
  supplierName: z.string().max(200).optional(),
  /** Major INR (rupees) */
  totalCost: z
    .number()
    .min(0, "Cost cannot be negative")
    .max(21_474_836.47, "Cost is too large")
    .optional(),
  note: z.string().max(1000).optional(),
});

export const adjustSupplySchema = z
  .object({ ...countCorrectionFields, supplyId: z.string().uuid("Pick an item") })
  .refine(countChanged, countUnchangedIssue);

export const createSeriesProductSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  brand: z.string().max(200).optional(),
  category: z.string().max(100).optional(),
  description: z.string().max(5000).optional(),
  seriesId: z.string().uuid("Pick a series"),
  variants: z
    .array(
      z.object({
        sizeMl: z.number().int().positive(),
        sku: z
          .string()
          .min(1, "Enter an item code")
          .max(64)
          .regex(/^[A-Za-z0-9._-]+$/, "Use letters, numbers, dots, dashes and underscores only"),
        /** Major INR (rupees) */
        retail: z.number().min(0, "Price cannot be negative"),
        cost: z.number().min(0, "Cost cannot be negative"),
      }),
    )
    .min(1, "Pick at least one size"),
});

export const assignProductSeriesSchema = z.object({
  productId: z.string().uuid(),
  seriesId: z.string().uuid().or(z.literal("")),
});

export type CreateSeriesInput = z.infer<typeof createSeriesSchema>;
export type UpdateSeriesInput = z.infer<typeof updateSeriesSchema>;
export type SeriesSizeFormInput = z.infer<typeof seriesSizeSchema>;
export type CreateSupplyInput = z.infer<typeof createSupplySchema>;
export type UpdateSupplyInput = z.infer<typeof updateSupplySchema>;
export type ReceiveSupplyInput = z.infer<typeof receiveSupplySchema>;
export type AdjustSupplyInput = z.infer<typeof adjustSupplySchema>;
export type CreateSeriesProductInput = z.infer<typeof createSeriesProductSchema>;
