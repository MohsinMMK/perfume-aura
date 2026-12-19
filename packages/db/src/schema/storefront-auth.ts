import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Better Auth tables isolated from the owner application's auth boundary. */
export const storefrontUser = pgTable("storefront_user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("storefront_user_email_lower_unique").on(table.email),
  index("storefront_user_created_at_idx").on(table.createdAt),
]);

export const storefrontSession = pgTable("storefront_session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => storefrontUser.id, { onDelete: "cascade" }),
}, (table) => [index("storefront_session_user_id_idx").on(table.userId)]);

export const storefrontAccount = pgTable("storefront_account", {
  id: text("id").primaryKey(),
  /** Legacy Better Auth 1.7.0–1.7.2 identity column; 1.7.3+ never writes it. */
  issuer: text("issuer"),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => storefrontUser.id, { onDelete: "cascade" }),
  /** Better Auth encrypts OAuth token values before these fields are persisted. */
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [
  index("storefront_account_user_id_idx").on(table.userId),
  uniqueIndex("storefront_account_provider_account_unique").on(
    table.providerId,
    table.accountId,
  ),
]);

/** Delivery PII is intentionally isolated from Better Auth user/session rows. */
export const storefrontCustomerProfile = pgTable("storefront_customer_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => storefrontUser.id, { onDelete: "cascade" }),
  recipientName: text("recipient_name").notNull(),
  phone: text("phone").notNull(),
  addressLine1: text("address_line_1").notNull(),
  addressLine2: text("address_line_2"),
  city: text("city").notNull(),
  state: text("state").notNull(),
  postalCode: text("postal_code").notNull(),
  country: text("country").notNull().default("IN"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [
  check("storefront_customer_profile_country_check", sql`${table.country} = 'IN'`),
  check("storefront_customer_profile_postal_check", sql`${table.postalCode} ~ '^[1-9][0-9]{5}$'`),
  check("storefront_customer_profile_phone_check", sql`${table.phone} ~ '^\\+91[6-9][0-9]{9}$'`),
]);

/**
 * The 36 ISO 3166-2:IN state and union territory subdivision codes, stored
 * without the `IN-` prefix (`country` is a separate column). Display names
 * live in application code. Source: ISO 3166-2:IN including the 2023-11-23
 * newsletter (CT→CG, OR→OD, TG→TS, UT→UK) and the 2020 DH merger.
 */
export const indianStateCodes = [
  "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DH", "DL", "GA", "GJ", "HP",
  "HR", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP", "MZ",
  "NL", "OD", "PB", "PY", "RJ", "SK", "TN", "TR", "TS", "UK", "UP", "WB",
] as const;

export type IndianStateCode = (typeof indianStateCodes)[number];

/** Application limit; a database trigger also refuses the eleventh row. */
export const storefrontCustomerAddressLimit = 10;

export const storefrontAddressTypeEnum = pgEnum("storefront_address_type", ["home", "work", "other"]);

const indianStateCodeList = sql.raw(indianStateCodes.map((code) => `'${code}'`).join(", "));

/**
 * Customer address book: up to 10 editable delivery addresses, at most one
 * default. Orders keep their own immutable `shipping_address_snapshot`, so a
 * saved address can be edited or erased without touching order records.
 */
export const storefrontCustomerAddresses = pgTable("storefront_customer_addresses", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => storefrontUser.id, { onDelete: "cascade" }),
  addressType: storefrontAddressTypeEnum("address_type").notNull().default("home"),
  recipientName: text("recipient_name").notNull(),
  phone: text("phone").notNull(),
  alternatePhone: text("alternate_phone"),
  /** House, flat or building. */
  addressLine1: text("address_line_1").notNull(),
  /** Area, street or locality. */
  addressLine2: text("address_line_2").notNull(),
  landmark: text("landmark"),
  city: text("city").notNull(),
  stateCode: text("state_code").$type<IndianStateCode>().notNull(),
  postalCode: text("postal_code").notNull(),
  country: text("country").notNull().default("IN"),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [
  index("storefront_customer_addresses_user_created_idx").on(table.userId, table.createdAt),
  uniqueIndex("storefront_customer_addresses_one_default_unique")
    .on(table.userId)
    .where(sql`${table.isDefault}`),
  check("storefront_customer_addresses_country_check", sql`${table.country} = 'IN'`),
  check("storefront_customer_addresses_postal_check", sql`${table.postalCode} ~ '^[1-9][0-9]{5}$'`),
  check("storefront_customer_addresses_phone_check", sql`${table.phone} ~ '^\\+91[6-9][0-9]{9}$'`),
  check(
    "storefront_customer_addresses_alternate_phone_check",
    sql`${table.alternatePhone} IS NULL OR (${table.alternatePhone} ~ '^\\+91[6-9][0-9]{9}$' AND ${table.alternatePhone} <> ${table.phone})`,
  ),
  check("storefront_customer_addresses_state_check", sql`${table.stateCode} IN (${indianStateCodeList})`),
  check(
    "storefront_customer_addresses_text_check",
    sql`btrim(${table.recipientName}) <> '' AND char_length(${table.recipientName}) <= 160
        AND btrim(${table.addressLine1}) <> '' AND char_length(${table.addressLine1}) <= 240
        AND btrim(${table.addressLine2}) <> '' AND char_length(${table.addressLine2}) <= 240
        AND (${table.landmark} IS NULL OR (btrim(${table.landmark}) <> '' AND char_length(${table.landmark}) <= 160))
        AND btrim(${table.city}) <> '' AND char_length(${table.city}) <= 120`,
  ),
]);

export const storefrontVerification = pgTable("storefront_verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [index("storefront_verification_identifier_idx").on(table.identifier)]);

export const storefrontRateLimit = pgTable("storefront_rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const storefrontUserRelations = relations(storefrontUser, ({ many }) => ({
  sessions: many(storefrontSession),
  accounts: many(storefrontAccount),
  addresses: many(storefrontCustomerAddresses),
}));

export const storefrontCustomerAddressRelations = relations(storefrontCustomerAddresses, ({ one }) => ({
  user: one(storefrontUser, {
    fields: [storefrontCustomerAddresses.userId],
    references: [storefrontUser.id],
  }),
}));

export const storefrontSessionRelations = relations(storefrontSession, ({ one }) => ({
  user: one(storefrontUser, {
    fields: [storefrontSession.userId],
    references: [storefrontUser.id],
  }),
}));

export const storefrontAccountRelations = relations(storefrontAccount, ({ one }) => ({
  user: one(storefrontUser, {
    fields: [storefrontAccount.userId],
    references: [storefrontUser.id],
  }),
}));
