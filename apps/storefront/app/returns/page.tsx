import type { Metadata } from "next";
import { EditorialPage } from "@/components/editorial-page";
import { PolicyDocumentPage } from "@/components/policy-document";
import { loadApprovedCommercePolicy } from "@/lib/commerce-policy";
import { returnsDocument } from "@/lib/policy-content";
import { resolvePolicyOperator } from "@/lib/policy-publication";
import { noIndexRobots } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Returns policy", alternates: { canonical: "/returns" }, robots: noIndexRobots };

export default async function ReturnsPage() {
  const operator = resolvePolicyOperator();
  if (operator) {
    const checkoutOpen = (await loadApprovedCommercePolicy()) !== null;
    return <PolicyDocumentPage document={returnsDocument(operator)} notice={checkoutOpen ? null : "Online ordering opens soon. Until then, buy in the Kondapur store or order on WhatsApp."} />;
  }
  return <EditorialPage eyebrow="Policy" title="Returns" intro="The complete return policy will cover eligibility, damaged items, cancellations, return-to-origin handling, and refund timing."><p className="border border-[color:rgb(245_228_199_/_30%)] p-5 text-sm leading-7 text-[color:rgb(245_228_199_/_58%)]">Online checkout remains unavailable until the return policy is published.</p></EditorialPage>;
}
