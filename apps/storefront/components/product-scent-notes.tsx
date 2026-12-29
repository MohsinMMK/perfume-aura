import Image from "next/image";
import Link from "next/link";
import {
  noteFamily,
  noteGroupArt,
  type ProductNoteGroup,
  type ProductScent,
} from "@/lib/product-scent";
import { scentFamilyDetails } from "@/lib/scent-guide-query";

const noteColour = (note: string) => {
  const family = noteFamily(note);
  return family ? scentFamilyDetails[family].swatch : "var(--aura-ivory)";
};

function NoteGroupCard({ group, index }: Readonly<{ group: ProductNoteGroup; index: number }>) {
  const art = noteGroupArt(group.notes);
  const isStage = group.stage !== "key";
  const lead = noteColour(group.notes[0] ?? "");
  return (
    <li
      data-note-stage={group.stage}
      className={`relative isolate flex flex-col overflow-hidden rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] bg-[var(--aura-elevated)] p-5 lg:p-7 ${isStage ? "min-h-[19rem] lg:min-h-[30rem]" : "min-h-[17rem] lg:min-h-[22rem]"}`}
    >
      <div
        className="absolute inset-0 -z-10 opacity-30"
        style={{ backgroundImage: `radial-gradient(120% 80% at 100% 100%, ${lead}, transparent 70%)` }}
        aria-hidden="true"
      />
      {art ? (
        <div className="absolute -bottom-6 -right-6 -z-10 h-36 w-40 lg:h-28 lg:w-32 rotate-[-8deg] opacity-80 xl:-bottom-8 xl:-right-4 xl:h-52 xl:w-56" aria-hidden="true">
          <Image data-motion-parallax src={art} alt="" fill sizes="(max-width: 1279px) 10rem, 14rem" className="object-contain" />
        </div>
      ) : null}
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="font-display text-3xl leading-none lg:text-4xl">{group.title}</h3>
        {isStage ? <span className="font-display text-lg text-[var(--aura-text-muted-on-ink)]" aria-hidden="true">0{index + 1}</span> : null}
      </div>
      <p className="mt-2 text-sm text-[color:rgb(245_228_199_/_70%)]">{group.moment}</p>
      <ul className={`mt-8 grid gap-3 lg:mt-auto lg:pt-10 ${isStage ? "" : "lg:max-w-4xl lg:grid-cols-3 lg:gap-y-6"}`}>
        {group.notes.map((note) => (
          <li key={note} className="flex items-center gap-3 font-display text-[1.65rem] leading-none lg:text-[2.1rem]">
            <span
              className="size-3 shrink-0 rounded-full ring-1 ring-[color:var(--aura-rule)]"
              style={{ backgroundColor: noteColour(note) }}
              aria-hidden="true"
            />
            <span className="min-w-0 text-balance">{note}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** The note pyramid and wear facts. Every product page uses this one section. */
export function ProductScentNotes({ scent }: Readonly<{ scent: ProductScent }>) {
  if (scent.groups.length === 0 && scent.facts.length === 0) return null;
  const { reference } = scent;
  const hasStages = scent.groups.some((group) => group.stage !== "key");
  const title = hasStages ? "How it unfolds" : scent.groups.length > 0 ? "What it smells of" : "When to wear it";
  return (
    <section
      data-product-notes
      aria-labelledby="product-notes-title"
      className="bg-[var(--aura-ink)] px-[var(--aura-gutter)] py-20 text-[var(--aura-ivory)] lg:px-[var(--aura-gutter-lg)] lg:py-28"
    >
      <div className="mx-auto max-w-[94rem]">
        <div className="grid gap-10 lg:grid-cols-[1fr_26rem] lg:items-end">
          <h2 id="product-notes-title" data-motion-copy className="font-display max-w-[9ch] text-[clamp(4rem,11vw,11rem)] leading-[0.74]">
            {title}
          </h2>
          {reference ? (
            <p className="max-w-md text-sm leading-6 text-[color:rgb(245_228_199_/_70%)]">
              {scent.groups.length > 0
                ? `These are the published notes of ${reference.name}${reference.version ? ` (${reference.version})` : ""}, the fragrance that inspired this one.`
                : `These details describe ${reference.name}, the fragrance that inspired this one.`}{" "}
              Perfume Aura is independent and not connected with that brand.
            </p>
          ) : null}
        </div>
        {scent.groups.length > 0 ? (
          <ul
            aria-label="Scent notes"
            className={`mt-12 grid gap-[var(--aura-gap)] ${scent.groups.length > 1 ? "lg:grid-cols-3" : ""}`}
          >
            {scent.groups.map((group, index) => <NoteGroupCard key={group.stage} group={group} index={index} />)}
          </ul>
        ) : null}
        {scent.facts.length > 0 ? (
          <dl className="mt-[var(--aura-gap)] grid grid-cols-2 gap-[var(--aura-gap)] lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
            {scent.facts.map((fact) => (
              <div key={fact.label} className="flex min-h-28 flex-col justify-between rounded-[var(--aura-radius)] border border-[color:var(--aura-rule)] p-4 lg:min-h-36 lg:p-5">
                <dt className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-[var(--aura-text-muted-on-ink)]">{fact.label}</dt>
                <dd className="font-display text-xl leading-none lg:text-3xl">
                  {fact.href ? (
                    <Link href={fact.href} className="inline-flex min-h-11 items-end underline decoration-1 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--aura-ivory)]">
                      {fact.value}
                    </Link>
                  ) : fact.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </section>
  );
}
