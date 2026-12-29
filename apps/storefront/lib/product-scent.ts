import type { StorefrontProduct } from "./catalog";
import { inspiredNotesBySlug } from "./inspired-notes";
import { scentAudienceBySlug } from "./scent-audience";
import { scentFamilyDetails } from "./scent-guide-query";
import { scentProfileBySlug, type ScentFamily } from "./scent-profile";

export type NoteStage = "top" | "heart" | "base" | "key";

export type ProductNoteGroup = Readonly<{
  stage: NoteStage;
  title: string;
  moment: string;
  notes: readonly string[];
}>;

export type ProductScentFact = Readonly<{
  label: string;
  value: string;
  href?: string;
}>;

/** What a product page may say about a scent. Resolve on the server only. */
export type ProductScent = Readonly<{
  /** Set when the facts describe the original fragrance, not our own record. */
  reference: Readonly<{ name: string; version: string | null }> | null;
  family: string | null;
  madeFor: string | null;
  madeForDetail: string | null;
  groups: readonly ProductNoteGroup[];
  facts: readonly ProductScentFact[];
}>;

const stageCopy: Readonly<Record<NoteStage, Readonly<{ title: string; moment: string }>>> = {
  top: { title: "Top", moment: "What you smell first" },
  heart: { title: "Heart", moment: "What it settles into" },
  base: { title: "Base", moment: "What stays the longest" },
  key: { title: "Key notes", moment: "What gives it its character" },
};

const wearerLabels = { men: "Men", women: "Women", unisex: "Everyone" } as const;

function groupNotes(
  notes: Readonly<Partial<Record<NoteStage, readonly string[]>>>,
): readonly ProductNoteGroup[] {
  return (["top", "heart", "base", "key"] as const).flatMap((stage) => {
    const names = notes[stage] ?? [];
    return names.length > 0 ? [{ stage, ...stageCopy[stage], notes: names }] : [];
  });
}

function joinFacts(parts: readonly (string | null)[]): string | null {
  return parts.filter((part): part is string => part != null).join(" · ") || null;
}

export function resolveProductScent(product: StorefrontProduct): ProductScent | null {
  if (product.publicationState === "published") {
    return {
      reference: null,
      family: product.family,
      madeFor: product.occasion,
      madeForDetail: joinFacts([product.audience, product.season]),
      groups: groupNotes(product.notes),
      facts: [
        { label: "Scent family", value: product.family },
        { label: "Made for", value: product.audience },
        { label: "Season", value: product.season },
        { label: "Occasion", value: product.occasion },
      ],
    };
  }

  // Signature and Unknown scents have no reference, so nothing is stated for them.
  if (product.collectionSlug !== "inspired") return null;
  const notes = inspiredNotesBySlug[product.slug];
  const profile = scentProfileBySlug[product.slug];
  const wearer = scentAudienceBySlug[product.slug];
  if (!notes && !profile) return null;

  const family = profile
    ? profile.families.map((name) => scentFamilyDetails[name].label).join(" & ")
    : null;
  const weather = !profile || profile.weather.length === 0
    ? null
    : profile.weather.length > 1
      ? "All year"
      : profile.weather[0] === "warm" ? "Warm weather" : "Cool weather";
  const moment = !profile || profile.moments.length === 0
    ? null
    : profile.moments.length > 1
      ? "Day & evening"
      : profile.moments[0] === "day" ? "Daytime" : "Evenings";
  const wearerLabel = wearer ? wearerLabels[wearer] : null;
  const leadFamily = profile?.families[0];

  return {
    reference: {
      name: product.name.replace(/^Inspired by /u, ""),
      version: notes?.version ?? null,
    },
    family,
    madeFor: moment ?? wearerLabel,
    madeForDetail: joinFacts([moment ? wearerLabel : null, weather]),
    groups: groupNotes(notes ?? {}),
    facts: [
      ...(family ? [{
        label: "Scent family",
        value: family,
        ...(leadFamily ? { href: `/fragrance-guide?family=${leadFamily}` } : {}),
      }] : []),
      ...(wearerLabel ? [{ label: "Made for", value: wearerLabel }] : []),
      ...(weather ? [{ label: "Best weather", value: weather }] : []),
      ...(moment ? [{ label: "Best time", value: moment }] : []),
    ],
  };
}

// First match wins, so the narrow words come before the broad ones.
const noteFamilyRules: readonly (readonly [RegExp, ScentFamily])[] = [
  [/\boud\b|agarwood/iu, "oud"],
  [/leather|suede/iu, "leather"],
  [/mint|leaf|leaves|lavandin/iu, "fresh"],
  [/juniper/iu, "woody"],
  [/truffle|tree sap|cypriol|kingwood|acajou|flint/iu, "woody"],
  [/orange blossom|neroli|rose(?!mary|wood)|jasmin|violet|iris|orris|lil(?:y|ac)|peony|magnolia|tuberose|geranium|ylang|freesia|orchid|gardenia|heliotrope|cyclamen|osmanthus|honeysuckle|mimosa|carnation|flower|floral|petal|lotus|hedione|wisteria|frangipani|marigold|hyacinth|nasturtium|petit ?grain|plumeria|acacia|azalea|narcissus|reseda|poppy|chamomile|daisy|blossom|muguet|creeper|passiflora|peonies/iu, "floral"],
  [/bergamot|lemon|lime\b|mandarin|orange|grapefruit|citr|yuzu|tangerine|clementine|kumquat|verbena|bigarade/iu, "citrus"],
  [/vanill|tonka|caramel|chocolat|cacao|cocoa|coffee|praline|sugar|honey|almond|chestnut|marshmallow|toffee|cand(?:y|ied)|cream|milk|hazelnut|date|dulce|popcorn|biscuit|rum\b|cognac|vodka|whisk|liqueur|marzipan|cake/iu, "gourmand"],
  [/pepper|cardamom|cinnamon|nutmeg|clove|saffron|ginger|cumin|coriander|spic|anise|tarragon|elemi|carvi/iu, "spicy"],
  [/marine|\bsea\b|aqua|water|ozon|salt|calone|oceanic|posidonia|algae|melon|cucumber|mineral|santolina/iu, "aquatic"],
  [/apple|pear|peach|apricot|plum|pineapple|cherry|berr|currant|cassis|mango|lychee|litchi|fig|grape|quince|rhubarb|pomegranate|raspberry|strawberry|fruit|passion|guava|kiwi|banana|coconut|papaya|raisin/iu, "fruity"],
  [/wood|cedar|sandal|vetiver|patchouli|oakmoss|moss|birch|cypress|pine|guaiac|gaiac|fir\b|teak|mahogany|cashmere|oak|juniper|akigala|papyrus|bamboo|clearwood|iso e|hinoki/iu, "woody"],
  [/musk|cashmeran|skin|ambrette|aldehyd|powder/iu, "musky"],
  [/amber|ambrox|ambergris|benzoin|labdanum|resin|incense|frankincense|olibanum|myrrh|opoponax|styrax|tolu|balsam|tobacco|cistus|hashish|cannabis|smok/iu, "amber"],
  [/lavend|mint|sage|rosemary|basil|thyme|artemisia|green|leaf|leaves|tea|herb|aromatic|wormwood|fern|galbanum|absinth|fresh|grass|bay|hay|seringa|mugwort|eucalyptus|myrtle|davana|iced/iu, "fresh"],
];

/** The scent family that gives a note its colour, or null when we do not know it. */
export function noteFamily(note: string): ScentFamily | null {
  return noteFamilyRules.find(([pattern]) => pattern.test(note))?.[1] ?? null;
}

const ingredientArt = [
  [/bergamot/iu, "/images/ingredient-bergamot.webp"],
  [/jasmin/iu, "/images/ingredient-jasmine.webp"],
  [/\boud\b|agarwood/iu, "/images/ingredient-oud.webp"],
  [/vanilla/iu, "/images/ingredient-vanilla.webp"],
] as const;

/** Artwork only for an ingredient that is really among the notes. */
export function noteGroupArt(notes: readonly string[]): string | null {
  return ingredientArt.find(([pattern]) => notes.some((note) => pattern.test(note)))?.[1] ?? null;
}

const properNoteWords = /^(?:[A-Z]{2}|Ambrox|Akigalawood|Cashmeran|Clearwood|Hedione|Iso|African|American|Arabian|Asian|Brazilian|Bulgarian|Calabrian|Ceylon|Chinese|Damas|Egyptian|French|Grasse|Haitian|Indian|Indonesian|Italian|Japanese|Java|Madagascar|Mediterranean|Moroccan|Mysore|Provence|Sicilian|Somali|Spanish|Sri|Tahitian|Texas|Tunisian|Turkish|Venezuelan|Virginia)/u;

function inSentence(note: string): string {
  return properNoteWords.test(note) ? note : note.charAt(0).toLowerCase() + note.slice(1);
}

function listNotes(notes: readonly string[]): string {
  const names = notes.slice(0, 3).map(inSentence);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** One plain sentence built only from the recorded notes, about the original when there is one. */
export function describeNotes({ groups, reference }: Pick<ProductScent, "groups" | "reference">): string | null {
  const find = (stage: NoteStage) => groups.find((group) => group.stage === stage)?.notes ?? [];
  const parts = [
    find("top").length > 0 ? `opens with ${listNotes(find("top"))}` : null,
    find("heart").length > 0 ? `moves into ${listNotes(find("heart"))}` : null,
    find("base").length > 0 ? `settles on ${listNotes(find("base"))}` : null,
  ].filter((part): part is string => part != null);
  if (parts.length > 0) {
    return `${reference?.name ?? "It"} ${parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`}.`;
  }
  return find("key").length > 0 ? `The key notes${reference ? ` of ${reference.name}` : ""} are ${listNotes(find("key"))}.` : null;
}

/** Scents that share the most families come first; catalog order breaks ties. */
export function selectRelatedProducts(
  product: StorefrontProduct,
  products: readonly StorefrontProduct[],
  limit = 3,
): readonly StorefrontProduct[] {
  const families: readonly ScentFamily[] = scentProfileBySlug[product.slug]?.families ?? [];
  const score = (candidate: StorefrontProduct) => {
    const other: readonly ScentFamily[] = scentProfileBySlug[candidate.slug]?.families ?? [];
    const shared = families.filter((family) => other.includes(family)).length;
    const sameLead = families.length > 0 && families[0] === other[0] ? 1 : 0;
    const sameCollection = candidate.collectionSlug === product.collectionSlug ? 1 : 0;
    return shared * 4 + sameLead * 2 + sameCollection;
  };
  return products
    .filter((candidate) => candidate.slug !== product.slug)
    .map((candidate, index) => ({ candidate, index, score: score(candidate) }))
    .toSorted((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, limit)
    .map(({ candidate }) => candidate);
}
