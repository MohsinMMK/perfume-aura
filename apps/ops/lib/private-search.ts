import "server-only";

import { cookies } from "next/headers";
import { cleanSearch } from "@/lib/commerce-search";

/**
 * Lists people search by a customer's name, phone or email. Those words must
 * not sit in an address bar, browser history or access log, so they stay in a
 * short-lived cookie and the address only carries `search=1`.
 */
const PRIVATE_SEARCHES = {
  orders: { cookie: "ops_order_search", path: "/commerce/orders" },
  invoices: { cookie: "ops_invoice_search", path: "/invoices" },
  customers: { cookie: "ops_customer_search", path: "/customers" },
} as const;

const SEARCH_SECONDS = 10 * 60;

type PrivateSearchList = keyof typeof PRIVATE_SEARCHES;

/** Keeps the submitted words; returns the address flag, or undefined when empty. */
export async function savePrivateSearch(
  list: PrivateSearchList,
  formData: FormData,
): Promise<"1" | undefined> {
  const search = cleanSearch(String(formData.get("search") ?? ""));
  if (!search) return undefined;
  const { cookie, path } = PRIVATE_SEARCHES[list];
  (await cookies()).set(cookie, search, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path,
    maxAge: SEARCH_SECONDS,
  });
  return "1";
}

/** The kept words when the address asks for them, otherwise an empty search. */
export async function readPrivateSearch(
  list: PrivateSearchList,
  flag: string | undefined,
): Promise<string> {
  if (flag !== "1") return "";
  return cleanSearch((await cookies()).get(PRIVATE_SEARCHES[list].cookie)?.value);
}
