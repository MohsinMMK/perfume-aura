import {
  and,
  db,
  desc,
  eq,
  resolveDeliverableState,
  sql,
  storefrontCustomerAddresses,
  storefrontCustomerAddressLimit,
  storefrontCustomerProfile,
  type IndianStateCode,
} from "@perfume-aura/db";
import { ZodError } from "zod";
import {
  indianStateNames,
  newAddressStateCode,
  type DeliveryAddress,
  type SavedAddress,
} from "./delivery-address";
import { deliveryAddressInputSchema, savedAddressInputSchema } from "./delivery-address-input";
import { findServiceablePin, isPinCheckAvailable } from "./delivery-serviceability";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<typeof db, "select">;

/** An address-book refusal whose message is safe to show the customer. */
export class AddressBookFullError extends Error {
  constructor() {
    super(`You can save up to ${storefrontCustomerAddressLimit} addresses. Delete one to add another.`);
    this.name = "AddressBookFullError";
  }
}

const savedAddressColumns = {
  id: storefrontCustomerAddresses.id,
  addressType: storefrontCustomerAddresses.addressType,
  recipientName: storefrontCustomerAddresses.recipientName,
  phone: storefrontCustomerAddresses.phone,
  alternatePhone: storefrontCustomerAddresses.alternatePhone,
  addressLine1: storefrontCustomerAddresses.addressLine1,
  addressLine2: storefrontCustomerAddresses.addressLine2,
  landmark: storefrontCustomerAddresses.landmark,
  city: storefrontCustomerAddresses.city,
  stateCode: storefrontCustomerAddresses.stateCode,
  postalCode: storefrontCustomerAddresses.postalCode,
  isDefault: storefrontCustomerAddresses.isDefault,
  updatedAt: storefrontCustomerAddresses.updatedAt,
};

function toSavedAddress(row: Omit<SavedAddress, "updatedAt"> & Readonly<{ updatedAt: Date }>): SavedAddress {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}

function ownedAddress(userId: string, addressId: string) {
  return and(
    eq(storefrontCustomerAddresses.id, addressId),
    eq(storefrontCustomerAddresses.userId, userId),
  );
}

async function readAddresses(reader: Reader, userId: string): Promise<SavedAddress[]> {
  const rows = await reader.select(savedAddressColumns).from(storefrontCustomerAddresses)
    .where(eq(storefrontCustomerAddresses.userId, userId))
    .orderBy(desc(storefrontCustomerAddresses.isDefault), desc(storefrontCustomerAddresses.updatedAt));
  return rows.map(toSavedAddress);
}

/**
 * Serializes one customer's address changes. This is the lock the database's
 * ten-address trigger takes, so counts and the single default stay exact.
 */
async function lockAddressBook(transaction: Transaction, userId: string): Promise<void> {
  await transaction.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended('storefront_customer_addresses:' || ${userId}, 0))`,
  );
}

async function clearDefault(transaction: Transaction, userId: string): Promise<void> {
  await transaction.update(storefrontCustomerAddresses)
    .set({ isDefault: false, updatedAt: sql`${storefrontCustomerAddresses.updatedAt}` })
    .where(and(
      eq(storefrontCustomerAddresses.userId, userId),
      eq(storefrontCustomerAddresses.isDefault, true),
    ));
}

/** The caller holds the address-book lock. */
async function insertAddress(
  transaction: Transaction,
  userId: string,
  address: DeliveryAddress,
  makeDefault: boolean,
): Promise<SavedAddress> {
  const existing = await readAddresses(transaction, userId);
  if (existing.length >= storefrontCustomerAddressLimit) throw new AddressBookFullError();
  const isDefault = makeDefault || !existing.some((saved) => saved.isDefault);
  if (isDefault) await clearDefault(transaction, userId);
  const [created] = await transaction.insert(storefrontCustomerAddresses)
    .values({ ...address, userId, isDefault }).returning(savedAddressColumns);
  if (!created) throw new Error("Address could not be saved");
  return toSavedAddress(created);
}

const stateCodesByName = new Map(
  Object.entries(indianStateNames).flatMap(([code, name]) => [
    [name.toLowerCase(), code as IndianStateCode],
    [code.toLowerCase(), code as IndianStateCode],
  ]),
);

function profileStateCode(state: string): IndianStateCode | null {
  return resolveDeliverableState(state) ??
    stateCodesByName.get(state.trim().toLowerCase().replace(/\s+/g, " ")) ?? null;
}

/**
 * Moves the single delivery profile the storefront used to write into the
 * address book, then deletes it. Migration 0021 copied the profiles once; a
 * profile saved after that copy is newer than its address, so it replaces it.
 * A profile the address book cannot hold (no area line, unknown state) stays
 * where it is until the customer changes the address book. The caller holds
 * the address-book lock.
 */
async function moveDeliveryProfile(
  transaction: Transaction,
  userId: string,
  discardUnusable: boolean,
): Promise<void> {
  const [profile] = await transaction.select().from(storefrontCustomerProfile)
    .where(eq(storefrontCustomerProfile.userId, userId)).for("update").limit(1);
  if (!profile) return;

  const existing = await readAddresses(transaction, userId);
  const copied = existing[0];
  if (!copied || profile.updatedAt.getTime() > Date.parse(copied.updatedAt)) {
    const stateCode = profileStateCode(profile.state);
    const parsed = deliveryAddressInputSchema.safeParse(profile);
    if (parsed.success && stateCode) {
      const address = { ...parsed.data, stateCode };
      if (!copied) {
        await insertAddress(transaction, userId, address, true);
      } else if (existing.length === 1) {
        await transaction.update(storefrontCustomerAddresses)
          .set({ ...address, updatedAt: profile.updatedAt })
          .where(ownedAddress(userId, copied.id));
      }
    } else if (!discardUnusable) {
      return;
    }
  }
  await transaction.delete(storefrontCustomerProfile)
    .where(eq(storefrontCustomerProfile.userId, userId));
}

/** The customer's address book, default first. */
export async function listCustomerAddresses(userId: string): Promise<SavedAddress[]> {
  const [profile] = await db.select({ userId: storefrontCustomerProfile.userId })
    .from(storefrontCustomerProfile).where(eq(storefrontCustomerProfile.userId, userId)).limit(1);
  if (profile) {
    await db.transaction(async (transaction) => {
      await lockAddressBook(transaction, userId);
      await moveDeliveryProfile(transaction, userId, false);
    });
  }
  return readAddresses(db, userId);
}

/** One saved address, or null when it does not exist or belongs to someone else. */
export async function getCustomerAddress(userId: string, addressId: string): Promise<SavedAddress | null> {
  const [row] = await db.select(savedAddressColumns).from(storefrontCustomerAddresses)
    .where(ownedAddress(userId, addressId)).limit(1);
  return row ? toSavedAddress(row) : null;
}

/**
 * A new PIN is stored as a Telangana one, and only the serviceability list can
 * say that it is. While that list is closed the address is saved unchecked;
 * checkout checks every PIN again.
 */
async function requireServedPin(reader: Reader, postalCode: string): Promise<void> {
  if (!isPinCheckAvailable() || await findServiceablePin(reader, postalCode)) return;
  throw new ZodError([{
    code: "custom",
    path: ["postalCode"],
    message: "Use a PIN code in our delivery area, within Telangana",
    input: postalCode,
  }]);
}

export async function createCustomerAddress(userId: string, rawInput: unknown): Promise<SavedAddress> {
  const { isDefault, ...input } = savedAddressInputSchema.parse(rawInput);
  await requireServedPin(db, input.postalCode);
  return db.transaction(async (transaction) => {
    await lockAddressBook(transaction, userId);
    await moveDeliveryProfile(transaction, userId, true);
    return insertAddress(transaction, userId, { ...input, stateCode: newAddressStateCode }, isDefault);
  });
}

/**
 * Returns null when the address is not this customer's. The default can only be
 * moved to another address, never switched off.
 */
export async function updateCustomerAddress(
  userId: string,
  addressId: string,
  rawInput: unknown,
): Promise<SavedAddress | null> {
  const { isDefault, ...input } = savedAddressInputSchema.parse(rawInput);
  return db.transaction(async (transaction) => {
    await lockAddressBook(transaction, userId);
    const [current] = await transaction.select(savedAddressColumns).from(storefrontCustomerAddresses)
      .where(ownedAddress(userId, addressId)).limit(1);
    if (!current) return null;
    if (input.postalCode !== current.postalCode) await requireServedPin(transaction, input.postalCode);
    if (isDefault && !current.isDefault) await clearDefault(transaction, userId);
    const [updated] = await transaction.update(storefrontCustomerAddresses).set({
      ...input,
      // An address copied from another state keeps it until its PIN changes.
      stateCode: input.postalCode === current.postalCode ? current.stateCode : newAddressStateCode,
      isDefault: isDefault || current.isDefault,
      updatedAt: new Date(),
    }).where(ownedAddress(userId, addressId)).returning(savedAddressColumns);
    return updated ? toSavedAddress(updated) : null;
  });
}

/** Deletes the address; the most recently changed one left becomes the default. */
export async function deleteCustomerAddress(userId: string, addressId: string): Promise<boolean> {
  return db.transaction(async (transaction) => {
    await lockAddressBook(transaction, userId);
    const [deleted] = await transaction.delete(storefrontCustomerAddresses)
      .where(ownedAddress(userId, addressId))
      .returning({ isDefault: storefrontCustomerAddresses.isDefault });
    if (!deleted) return false;
    const [next] = await readAddresses(transaction, userId);
    if (deleted.isDefault && next) {
      await transaction.update(storefrontCustomerAddresses)
        .set({ isDefault: true, updatedAt: sql`${storefrontCustomerAddresses.updatedAt}` })
        .where(ownedAddress(userId, next.id));
    }
    return true;
  });
}

const comparedFields = [
  "recipientName", "phone", "alternatePhone", "addressLine1", "addressLine2",
  "landmark", "city", "stateCode", "postalCode",
] as const satisfies readonly (keyof DeliveryAddress)[];

/**
 * Saves the address typed at checkout inside the order's transaction. A repeat
 * of a saved address or a full address book never stops the order.
 */
export async function saveCheckoutAddress(
  transaction: Transaction,
  userId: string,
  address: DeliveryAddress,
): Promise<void> {
  await lockAddressBook(transaction, userId);
  await moveDeliveryProfile(transaction, userId, true);
  const existing = await readAddresses(transaction, userId);
  if (existing.length >= storefrontCustomerAddressLimit) return;
  if (existing.some((saved) => comparedFields.every((field) => saved[field] === address[field]))) return;
  await insertAddress(transaction, userId, address, false);
}
