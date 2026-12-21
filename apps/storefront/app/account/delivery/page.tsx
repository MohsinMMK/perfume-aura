import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, storefrontCustomerAddressLimit } from "@perfume-aura/db";
import { AccountPage } from "@/components/account-page";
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
  return (
    <AccountPage
      section="/account/delivery"
      title="Delivery addresses"
      description={`Save up to ${storefrontCustomerAddressLimit} addresses and pick one at checkout. Past orders keep the address they were placed with.`}
    >
      <AddressBook
        addresses={addresses}
        deliveryAreas={isPinCheckAvailable() ? await deliveryAreaByAddress(db, addresses) : null}
        limit={storefrontCustomerAddressLimit}
      />
    </AccountPage>
  );
}
