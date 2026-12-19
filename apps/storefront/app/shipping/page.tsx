import type { Metadata } from "next";
import { EditorialPage } from "@/components/editorial-page";
import { PolicyDocumentPage } from "@/components/policy-document";
import { loadApprovedCommercePolicy } from "@/lib/commerce-policy";
import { shippingDocument } from "@/lib/policy-content";
import { resolvePolicyOperator } from "@/lib/policy-publication";
import { noIndexRobots } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Shipping policy", alternates: { canonical: "/shipping" }, robots: noIndexRobots };

export default async function ShippingPage() {
  const operator = resolvePolicyOperator();
  if (operator) {
    const checkoutOpen = (await loadApprovedCommercePolicy()) !== null;
    return <PolicyDocumentPage document={shippingDocument(operator)} notice={checkoutOpen ? null : "Online ordering opens soon. Until then, buy in the Kondapur store or order on WhatsApp."} />;
  }
  return <EditorialPage eyebrow="Policy" title="Shipping" intro="Delivery within Telangana is planned. Delivery fees, courier service levels, dispatch timing, and estimates will be published when confirmed."><p className="border border-[color:rgb(245_228_199_/_30%)] p-5 text-sm leading-7 text-[color:rgb(245_228_199_/_58%)]">Online checkout is not available until shipping details are published.</p></EditorialPage>;
}
