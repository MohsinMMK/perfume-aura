import { BUSINESS_TIMEZONE } from "./business-time";
import { and, asc, eq, sql } from "drizzle-orm";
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
    .where(and(eq(customers.status, "active"), sql`${savedPhoneDigits} = ${digits}`))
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

export async function createCustomerInTransaction(
  tx: DbTransaction,
  input: NewCustomerInput,
): Promise<string> {
  const name = input.name.trim();
  if (!name) {
    throw new DomainError("INVALID_INPUT", "Customer name is required");
  }

  const digits = phoneDigits(input.phone);
  if (digits && !input.allowSharedPhone) {
    // Two people saving the same new number at once must not both pass the check.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`ops-customer-phone:${digits}`}))`,
    );
    const matches = await phoneMatches(tx, digits);
    if (matches.length > 0) throw new CustomerPhoneTakenError(matches);
  }

  const [created] = await tx
    .insert(customers)
    .values({
      name,
      email: emptyToNull(input.email),
      phone: emptyToNull(input.phone),
      addressLine: emptyToNull(input.addressLine),
      city: emptyToNull(input.city),
      notes: emptyToNull(input.notes),
      status: "active",
    })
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
