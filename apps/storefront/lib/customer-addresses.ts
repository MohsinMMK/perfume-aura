import {
  and,
  db,
  desc,
  eq,
  resolveIndianState,
  sql,
  storefrontCustomerAddresses,
  storefrontCustomerAddressLimit,
  storefrontCustomerProfile,
  type IndianStateCode,
} from "@perfume-aura/db";
import { ZodError } from "zod";
import type { DeliveryAddress, SavedAddress } from "./delivery-address";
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
    const stateCode = resolveIndianState(profile.state);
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

function addressFieldError(field: "postalCode" | "stateCode", message: string, input: unknown): ZodError {
  return new ZodError([{ code: "custom", path: [field], message, input }]);
}

/**
 * The state the PIN list names for this PIN, which must be on it. While the
 * list is closed the address is saved unchecked with the state the customer
 * chose; checkout checks every PIN again.
 */
async function newAddressState(
  reader: Reader,
  input: Readonly<{ postalCode: string; stateCode?: IndianStateCode }>,
): Promise<IndianStateCode> {
  if (isPinCheckAvailable()) {
    const pin = await findServiceablePin(reader, input.postalCode);
    if (pin) return pin.stateCode;
    throw addressFieldError("postalCode", `We do not deliver to ${input.postalCode} yet. Use another PIN code.`, input.postalCode);
  }
  if (input.stateCode) return input.stateCode;
  throw addressFieldError("stateCode", "Choose the state", input.stateCode);
}

export async function createCustomerAddress(userId: string, rawInput: unknown): Promise<SavedAddress> {
  const { isDefault, ...input } = savedAddressInputSchema.parse(rawInput);
  const stateCode = await newAddressState(db, input);
  return db.transaction(async (transaction) => {
    await lockAddressBook(transaction, userId);
    await moveDeliveryProfile(transaction, userId, true);
    return insertAddress(transaction, userId, { ...input, stateCode }, isDefault);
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
    let { stateCode } = current;
    if (input.postalCode !== current.postalCode) {
      stateCode = await newAddressState(transaction, input);
    } else if (isPinCheckAvailable()) {
      // An unchanged PIN may have left the list, so it is not refused here.
      stateCode = (await findServiceablePin(transaction, input.postalCode))?.stateCode ?? stateCode;
    } else {
      stateCode = input.stateCode ?? stateCode;
    }
    if (isDefault && !current.isDefault) await clearDefault(transaction, userId);
    const [updated] = await transaction.update(storefrontCustomerAddresses).set({
      ...input,
      stateCode,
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
