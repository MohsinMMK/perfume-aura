import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db, storefrontCustomerAddressLimit } from "@perfume-aura/db";
import { CheckoutForm } from "@/components/checkout-form";
import { createCustomerAuth } from "@/lib/customer-auth";
import { isCustomerAuthEnabled } from "@/lib/customer-auth-policy";
import { loadApprovedCommercePolicy } from "@/lib/commerce-policy";
import { listCustomerAddresses } from "@/lib/customer-addresses";
import { deliveryAreaByAddress } from "@/lib/delivery-serviceability";
import { noIndexRobots } from "@/lib/seo";

export const metadata: Metadata = { title: "Checkout", robots: noIndexRobots };

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  if (!isCustomerAuthEnabled()) notFound();
  // COMMERCE: /checkout is 404 unless the env release and DB checkout_enabled are both open.
  const policy = await loadApprovedCommercePolicy();
  if (!policy) notFound();
  const session = await createCustomerAuth().api.getSession({ headers: await headers() });
  if (!session?.user) redirect("/account/sign-in?callbackURL=/checkout");
  if (!session.user.emailVerified) redirect("/account/sign-in?callbackURL=/checkout&verification=required");
  const addresses = await listCustomerAddresses(session.user.id);
  return (
    <section className="aura-checkout bg-[var(--aura-ink)]">
      <CheckoutForm
        email={session.user.email}
        addresses={addresses}
        deliveryAreas={await deliveryAreaByAddress(db, addresses)}
        addressLimitReached={addresses.length >= storefrontCustomerAddressLimit}
        deliveryCharge={{
          flatShippingAmountMinor: policy.flatShippingAmountMinor,
          freeShippingThresholdMinor: policy.freeShippingThresholdMinor,
        }}
      />
    </section>
  );
}
