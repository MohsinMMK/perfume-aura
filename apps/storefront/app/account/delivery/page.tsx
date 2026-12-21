import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, storefrontCustomerAddressLimit } from "@perfume-aura/db";
import { AddressBook } from "@/components/address-book";
import { createCustomerAuth } from "@/lib/customer-auth";
import { listCustomerAddresses } from "@/lib/customer-addresses";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { deliveryAreaByAddress, isPinCheckAvailable } from "@/lib/delivery-serviceability";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Delivery addresses", robots: noIndexRobots };
export const dynamic = "force-dynamic";

export default async function DeliveryPage() {
  const session = isCustomerAuthEnabled()
    ? await createCustomerAuth().api.getSession({ headers: await headers() })
    : null;
  if (!session?.user) redirect("/account/sign-in?callbackURL=/account/delivery");
  const addresses = await listCustomerAddresses(session.user.id);
  return <>
    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#79633e]">Customer account</p>
    <h1 className="mt-3 font-display text-5xl sm:text-7xl">Delivery addresses</h1>
    <p className="mt-5 max-w-2xl text-sm leading-6 text-[#5f584f]">Save up to {storefrontCustomerAddressLimit} addresses and pick one at checkout. Past orders keep the address they were placed with.</p>
    <AddressBook
      addresses={addresses}
      deliveryAreas={isPinCheckAvailable() ? await deliveryAreaByAddress(db, addresses) : null}
      limit={storefrontCustomerAddressLimit}
    />
  </>;
}
