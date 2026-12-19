import type { Metadata } from "next";
import { EditorialPage } from "@/components/editorial-page";
import { PolicyDocumentPage } from "@/components/policy-document";
import { termsDocument } from "@/lib/policy-content";
import { resolvePolicyOperator } from "@/lib/policy-publication";
import { noIndexRobots } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Terms", alternates: { canonical: "/terms" }, robots: noIndexRobots };

export default function TermsPage() {
  const operator = resolvePolicyOperator();
  if (operator) return <PolicyDocumentPage document={termsDocument(operator)} />;
  return <EditorialPage eyebrow="Policy" title="Terms" intro="The complete terms will cover order acceptance, pricing errors, cancellations, prepaid payment states, refunds, delivery, intellectual property, liability, disputes, and governing law."><p className="border border-[color:rgb(245_228_199_/_30%)] p-5 text-sm leading-7 text-[color:rgb(245_228_199_/_58%)]">Online checkout remains unavailable until the complete terms are published.</p></EditorialPage>;
}
