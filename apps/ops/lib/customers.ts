"use server";

import {
  createCustomer,
  CustomerPhoneTakenError,
  customers,
  db,
  eq,
  findCustomersByPhone,
  type CustomerPhoneMatch,
} from "@perfume-aura/db";
import {
  archiveCustomerSchema,
  createCustomerSchema,
  customerPhoneSchema,
  updateCustomerSchema,
} from "@perfume-aura/validators";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "@/lib/session";
import {
  actionError,
  actionOk,
  type ActionResult,
  zodFieldErrors,
} from "@/lib/action-result";
import {
  readCustomerOverview,
  readCustomers,
  readPossibleWebsiteOrders,
  type CustomerListItem,
  type CustomerListRow,
  type CustomerOverview,
  type NewCustomerResult,
  type PossibleWebsiteOrder,
} from "@/lib/customer-reads";
import { hasOpsCapability } from "@/lib/ops-access";
import { paginationHref, type PaginatedResult } from "@/lib/pagination";
import { savePrivateSearch } from "@/lib/private-search";
import { logError } from "@/lib/log-error";

export type CustomerDetail = CustomerListItem & {
  addressLine: string | null;
  notes: string | null;
  updatedAt: Date;
};

function emptyToNull(value: string | undefined | null): string | null {
  if (value === undefined || value === null) return null;
  const t = value.trim();
  return t.length === 0 ? null : t;
}

export async function listCustomers(opts?: {
  search?: string;
  status?: "active" | "archived" | "all";
  page?: number;
}): Promise<PaginatedResult<CustomerListRow>> {
  const session = await requireCapability("customers.view");
  return readCustomers({
    ...opts,
    canSeeMoney: hasOpsCapability(session.user.role, "finance.view"),
  });
}

/** Searches the list without putting a name or phone in the address. */
export async function searchCustomersAction(formData: FormData): Promise<void> {
  await requireCapability("customers.view");
  const status = String(formData.get("status") ?? "");
  redirect(paginationHref("/customers", 1, {
    status: status === "archived" || status === "all" ? status : undefined,
    search: await savePrivateSearch("customers", formData),
  }));
}

export async function getCustomer(
  id: string,
): Promise<CustomerDetail | null> {
  await requireCapability("customers.view");
  const [row] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, id))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    city: row.city,
    addressLine: row.addressLine,
    notes: row.notes,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getCustomerOverview(
  customerId: string,
): Promise<CustomerOverview> {
  const session = await requireCapability("customers.view");
  return readCustomerOverview(customerId, {
    canSeeMoney: hasOpsCapability(session.user.role, "finance.view"),
  });
}

/** Website orders with this customer's email or phone; never merged. */
export async function listPossibleWebsiteOrders(
  customerId: string,
): Promise<PossibleWebsiteOrder[]> {
  await requireCapability("customers.view");
  await requireCapability("commerce.view");
  return readPossibleWebsiteOrders(customerId);
}

export async function listActiveCustomersForSelect(): Promise<
  { id: string; name: string; phone: string | null }[]
> {
  await requireCapability("customers.view");
  return db
    .select({ id: customers.id, name: customers.name, phone: customers.phone })
    .from(customers)
    .where(eq(customers.status, "active"))
    .orderBy(customers.name, customers.id);
}

/** Who has this number already; saving checks again on its own. */
export async function listCustomersWithPhone(
  raw: unknown,
): Promise<CustomerPhoneMatch[]> {
  await requireCapability("customers.view");
  const phone = customerPhoneSchema.safeParse(raw);
  return phone.success ? findCustomersByPhone(phone.data) : [];
}

export async function createCustomerAction(
  raw: unknown,
): Promise<NewCustomerResult<{ customerId: string }>> {
  try {
    await requireCapability("customers.create");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = createCustomerSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  try {
    const customerId = await createCustomer(parsed.data);
    revalidatePath("/customers");
    revalidatePath("/invoices");
    return actionOk({ customerId });
  } catch (error) {
    if (error instanceof CustomerPhoneTakenError) {
      return { ok: false, error: error.message, phoneMatches: error.matches };
    }
    logError("[createCustomer]", error);
    return actionError("Could not save the customer. Try again.");
  }
}

export async function updateCustomerAction(
  raw: unknown,
): Promise<ActionResult> {
  try {
    await requireCapability("customers.update");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = updateCustomerSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  try {
    const updated = await db
      .update(customers)
      .set({
        name: parsed.data.name.trim(),
        email: emptyToNull(parsed.data.email),
        phone: emptyToNull(parsed.data.phone),
        addressLine: emptyToNull(parsed.data.addressLine),
        city: emptyToNull(parsed.data.city),
        notes: emptyToNull(parsed.data.notes),
        updatedAt: new Date(),
      })
      .where(eq(customers.id, parsed.data.customerId))
      .returning({ id: customers.id });

    if (updated.length === 0) return actionError("Customer not found");
    revalidatePath("/customers");
    revalidatePath(`/customers/${parsed.data.customerId}`);
    return actionOk();
  } catch (err) {
    logError("[updateCustomer]", err);
    return actionError("Could not update customer");
  }
}

export async function archiveCustomerAction(
  raw: unknown,
): Promise<ActionResult> {
  try {
    await requireCapability("customers.archive");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = archiveCustomerSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Invalid customer");
  }

  try {
    await db
      .update(customers)
      .set({ status: "archived", updatedAt: new Date() })
      .where(eq(customers.id, parsed.data.customerId));
    revalidatePath("/customers");
    revalidatePath(`/customers/${parsed.data.customerId}`);
    return actionOk();
  } catch (err) {
    logError("[archiveCustomer]", err);
    return actionError("Could not archive customer");
  }
}
