import { BUSINESS_TIMEZONE } from "./business-time";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { DomainError } from "./domain-errors";
import { customers } from "./schema";
import { runDomainTransaction, type DbTransaction } from "./transactions";

export type NewCustomerInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
  notes?: string | null;
  /** The person was shown who has this number and wants a separate customer. */
  allowSharedPhone?: boolean;
};

export type CustomerPhoneMatch = {
  id: string;
  name: string;
  phone: string | null;
  city: string | null;
  /** The business day they were saved, ready to show: two people can share a name. */
  addedOn: string;
};

export const MAX_PHONE_MATCHES = 5;

/** A leading 0, or India's 91 in front of a ten-digit number. */
const PHONE_PREFIX = "^0*(91(?=0?[0-9]{10}$))?0*";

/** The digits that make two spellings of one number equal; "" when there are none. */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? "").replace(/[^0-9]/g, "").replace(new RegExp(PHONE_PREFIX), "");
}

/** The same rule as `phoneDigits`, for the numbers already saved. */
const savedPhoneDigits = sql`regexp_replace(regexp_replace(${customers.phone}, '[^0-9]', '', 'g'), ${PHONE_PREFIX}, '')`;

/** Saved customers who have the number already. Nothing was written. */
export class CustomerPhoneTakenError extends DomainError {
  readonly matches: CustomerPhoneMatch[];

  constructor(matches: CustomerPhoneMatch[]) {
    super(
      "CONFLICT",
      matches.length === 1
        ? `${matches[0]!.name} already has this number`
        : "These customers already have this number",
    );
    this.name = "CustomerPhoneTakenError";
    this.matches = matches;
  }
}

async function phoneMatches(
  tx: DbTransaction,
  digits: string,
  exceptCustomerId?: string,
): Promise<CustomerPhoneMatch[]> {
  if (!digits) return [];
  return tx
    .select({
      id: customers.id,
      name: customers.name,
      phone: customers.phone,
      city: customers.city,
      addedOn: sql<string>`to_char(${customers.createdAt} at time zone ${BUSINESS_TIMEZONE}, 'DD-Mon-YYYY')`,
    })
    .from(customers)
    .where(
      and(
        eq(customers.status, "active"),
        sql`${savedPhoneDigits} = ${digits}`,
        exceptCustomerId ? ne(customers.id, exceptCustomerId) : undefined,
      ),
    )
    .orderBy(asc(customers.createdAt), asc(customers.id))
    .limit(MAX_PHONE_MATCHES);
}

/** Active customers with this number, longest known first. */
export async function findCustomersByPhone(
  phone: string,
): Promise<CustomerPhoneMatch[]> {
  return runDomainTransaction((tx) => phoneMatches(tx, phoneDigits(phone)));
}

function emptyToNull(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function customerValues(input: NewCustomerInput) {
  const name = input.name.trim();
  if (!name) {
    throw new DomainError("INVALID_INPUT", "Customer name is required");
  }
  return {
    name,
    email: emptyToNull(input.email),
    phone: emptyToNull(input.phone),
    addressLine: emptyToNull(input.addressLine),
    city: emptyToNull(input.city),
    notes: emptyToNull(input.notes),
  };
}

async function refuseTakenPhone(
  tx: DbTransaction,
  digits: string,
  exceptCustomerId?: string,
): Promise<void> {
  // Two people saving the same new number at once must not both pass the check.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`ops-customer-phone:${digits}`}))`,
  );
  const matches = await phoneMatches(tx, digits, exceptCustomerId);
  if (matches.length > 0) throw new CustomerPhoneTakenError(matches);
}

export async function createCustomerInTransaction(
  tx: DbTransaction,
  input: NewCustomerInput,
): Promise<string> {
  const values = customerValues(input);
  const digits = phoneDigits(input.phone);
  if (digits && !input.allowSharedPhone) await refuseTakenPhone(tx, digits);

  const [created] = await tx
    .insert(customers)
    .values({ ...values, status: "active" })
    .returning({ id: customers.id });
  if (!created) {
    throw new DomainError("CONFLICT", "Failed to create customer");
  }
  return created.id;
}

/** Saves a customer, unless an active one already has the phone number. */
export async function createCustomer(input: NewCustomerInput): Promise<string> {
  return runDomainTransaction((tx) => createCustomerInTransaction(tx, input));
}

/**
 * Saves changed details. A new number that another active customer already has
 * is refused, unless the person was shown who has it and wants to share it. The
 * same number written another way is not a new number.
 */
export async function updateCustomer(
  customerId: string,
  input: NewCustomerInput & {
    /** What the form was filled from; another person's later save is never lost. */
    expectedUpdatedAt?: string;
  },
): Promise<void> {
  const values = customerValues(input);
  await runDomainTransaction(async (tx) => {
    const [saved] = await tx
      .select({ phone: customers.phone, updatedAt: customers.updatedAt })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for("update");
    if (!saved) throw new DomainError("NOT_FOUND", "Customer not found");
    if (input.expectedUpdatedAt && input.expectedUpdatedAt !== saved.updatedAt.toISOString()) {
      throw new DomainError(
        "STALE_WRITE",
        "Someone else changed this customer after you opened the form. Reload the page and try again.",
      );
    }

    const digits = phoneDigits(input.phone);
    if (digits && digits !== phoneDigits(saved.phone) && !input.allowSharedPhone) {
      await refuseTakenPhone(tx, digits, customerId);
    }
    await tx
      .update(customers)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(customers.id, customerId));
  });
}

/**
 * Brings an archived customer back. Refused while another active customer has
 * the same number, so one person is not left with two records in use.
 */
export async function restoreCustomer(customerId: string): Promise<void> {
  await runDomainTransaction(async (tx) => {
    const [saved] = await tx
      .select({ phone: customers.phone, status: customers.status })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for("update");
    if (!saved) throw new DomainError("NOT_FOUND", "Customer not found");
    if (saved.status === "active") return;

    const digits = phoneDigits(saved.phone);
    if (digits) await refuseTakenPhone(tx, digits, customerId);
    await tx
      .update(customers)
      .set({ status: "active", updatedAt: new Date() })
      .where(eq(customers.id, customerId));
  });
}
