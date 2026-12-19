import { EditorialPage } from "@/components/editorial-page";
import type { PolicyDocument } from "@/lib/policy-content";
import { policyEffectiveDate } from "@/lib/policy-publication";

export function PolicyDocumentPage({ document, notice }: Readonly<{ document: PolicyDocument; notice?: string | null }>) {
  return (
    <EditorialPage eyebrow="Policy" title={document.title} intro={document.intro}>
      <div className="grid max-w-3xl gap-10 text-sm leading-7 text-[color:rgb(245_228_199_/_78%)]">
        <p className="text-xs uppercase tracking-[0.14em] text-[var(--aura-text-muted-on-ink)]">Last updated {policyEffectiveDate}</p>
        {notice ? <p className="border border-[color:rgb(245_228_199_/_30%)] p-5">{notice}</p> : null}
        {document.sections.map((section) => (
          <section key={section.heading} aria-labelledby={sectionId(section.heading)} className="grid gap-3">
            <h2 id={sectionId(section.heading)} className="font-display text-2xl leading-tight text-[var(--aura-ivory)]">{section.heading}</h2>
            {section.blocks.map((block, index) => typeof block === "string"
              ? <p key={index}>{block}</p>
              : <ul key={index} className="grid list-disc gap-2 pl-5">{block.list.map((item) => <li key={item}>{item}</li>)}</ul>)}
          </section>
        ))}
      </div>
    </EditorialPage>
  );
}

function sectionId(heading: string): string {
  return `policy-${heading.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/(^-|-$)/gu, "")}`;
}
