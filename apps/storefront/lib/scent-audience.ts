// Wearer grouping for the "Shop by wearer" rows. Each value follows how the
// Inspired reference is presented by its brand or major retailers. Signature
// and Unknown scents, references sold in both men's and women's versions,
// and low-confidence matches are pending an owner decision and stay out.
import type { StorefrontProduct } from "./catalog";

export type ScentAudience = "men" | "women" | "unisex";

export const scentAudienceBySlug: Readonly<Record<string, ScentAudience>> = {
  "inspired-by-bvlgari-tygar": "men",
  "inspired-by-dior-sauvage": "men",
  "inspired-by-louis-vuitton-afternoon-swim": "men",
  "inspired-by-creed-green-irish-tweed": "men",
  "inspired-by-creed-aventus": "men",
  "inspired-by-rasasi-hawas-for-him": "men",
  "inspired-by-roja-parfums-elysium-pour-homme": "men",
  "inspired-by-emporio-armani-stronger-with-you": "men",
  "inspired-by-gissah-hudson-valley": "unisex",
  "inspired-by-gucci-flora": "women",
  "inspired-by-yves-saint-laurent-y": "men",
  "inspired-by-xerjoff-alexandria-ii": "unisex",
  "inspired-by-ajmal-aurum": "women",
  "inspired-by-nasomatto-black-afgano": "unisex",
  "inspired-by-giorgio-armani-acqua-di-gio": "men",
  "inspired-by-azzaro-chrome": "men",
  "inspired-by-versace-pour-homme": "men",
  "inspired-by-ralph-lauren-polo-sport": "men",
  "inspired-by-chanel-bleu-de-chanel": "men",
  "inspired-by-prada-luna-rossa": "men",
  "inspired-by-calvin-klein-ck-one": "unisex",
  "inspired-by-rasasi-hawas-ice": "men",
  "inspired-by-bvlgari-aqva-pour-homme": "men",
  "inspired-by-ralph-lauren-polo-blue": "men",
  "inspired-by-davidoff-cool-water-woman": "women",
  "inspired-by-davidoff-cool-water": "men",
  "inspired-by-versace-bright-crystal": "women",
  "inspired-by-cristiano-ronaldo-cr7": "men",
  "inspired-by-dunhill-icon": "men",
  "inspired-by-diptyque-tam-dao": "unisex",
  "inspired-by-rabanne-1-million-lucky": "men",
  "inspired-by-carolina-herrera-212-men": "men",
  "inspired-by-carolina-herrera-212-vip-men": "men",
  "inspired-by-azzaro-the-most-wanted": "men",
  "inspired-by-tom-ford-oud-wood": "unisex",
  "inspired-by-jimmy-choo-i-want-choo": "women",
  "inspired-by-burberry-her": "women",
  "inspired-by-rabanne-1-million": "men",
  "inspired-by-giorgio-armani-si-passione": "women",
  "inspired-by-ralph-lauren-polo-sport-woman": "women",
  "inspired-by-jean-paul-gaultier-ultra-male": "men",
  "inspired-by-gucci-bloom": "women",
  "inspired-by-viktor-rolf-flowerbomb": "women",
  "inspired-by-chanel-coco": "women",
  "inspired-by-rabanne-invictus": "men",
  "inspired-by-yves-saint-laurent-libre": "women",
  "inspired-by-xerjoff-erba-pura": "unisex",
  "inspired-by-maison-francis-kurkdjian-baccarat-rouge-540": "unisex",
  "inspired-by-louis-vuitton-ombre-nomade": "unisex",
  "inspired-by-prada-candy": "women",
  "inspired-by-dior-homme-intense": "men",
  "inspired-by-parfums-de-marly-delina": "women",
  "inspired-by-rabanne-1-million-elixir": "men",
  "inspired-by-narciso-rodriguez-for-her": "women",
  "inspired-by-carolina-herrera-good-girl": "women",
  "inspired-by-yves-saint-laurent-black-opium": "women",
  "inspired-by-hermes-terre-dhermes": "men",
  "inspired-by-tom-ford-tobacco-vanille": "unisex",
  "inspired-by-victorias-secret-bombshell": "women",
  "inspired-by-bvlgari-man-in-black": "men",
  "inspired-by-versace-dylan-blue-pour-homme": "men",
  "inspired-by-tom-ford-ombre-leather": "unisex",
  "inspired-by-dior-purple-oud": "unisex",
  "inspired-by-lattafa-yara-candy": "women",
  "inspired-by-lattafa-khamrah": "unisex",
  "inspired-by-ajmal-wisal": "women",
  "inspired-by-lattafa-khamrah-qahwa": "unisex",
  "inspired-by-rasasi-daarej-pour-homme": "men",
  "inspired-by-al-rehab-sabaya": "women",
  "inspired-by-gissah-imperial-valley": "unisex",
};

export const pendingScentAudienceSlugs: readonly string[] = [
  "white-oud",
  "coffee",
  "oud-saffron",
  "inspired-by-calvin-klein-escape",
  "heaven-rose",
  "rose-elegance",
  "hugo-boss",
  "inspired-by-al-rehab-blue",
  "inspired-by-jean-paul-gaultier-scandal",
  "inspired-by-armaf-club-de-nuit",
  "inspired-by-tom-ford-black-orchid",
  "inspired-by-al-rehab-choco-musk",
  "inspired-by-burberry-weekend",
  "oud-of-aura",
  "arabian-oud",
  "leather-noir",
  "amber-al-oud",
  "inspired-by-gucci-guilty",
  "candy-oud",
  "oud-mumtaz",
  "inspired-by-cristiano-ronaldo-cr7-sport",
  "fawake",
  "mysore-sandal",
  "areen-al-oud",
  "regent-noir",
  "velour-venom",
  "serpent-noir",
  "kingdom-elixir",
  "azure-tides",
  "crimson-elixir",
  "eternal-athena",
  "blush-petal",
  "sahara-bloom",
  "zayan-prestige",
  "smoked-crimson",
  "desert-crown-oud",
  "oud-of-dubai",
  "royal-stabler",
  "velvet-petal",
  "rouge-lumina",
  "petalia-noir",
  "rose-valeria",
  "celestial-ember",
  "visionnaire",
];

export const scentAudienceRows = [
  {
    audience: "men",
    label: "Scents for men",
    title: "Men",
    accent: "var(--aura-brass)",
    description: "Inspired by fragrances their houses present for men.",
  },
  {
    audience: "women",
    label: "Scents for women",
    title: "Women",
    accent: "var(--aura-orange)",
    description: "Inspired by fragrances their houses present for women.",
  },
  {
    audience: "unisex",
    label: "Unisex scents",
    title: "Unisex",
    accent: "var(--aura-ivory)",
    description: "Shared scents and ouds presented for everyone.",
  },
] as const satisfies readonly Readonly<{
  audience: ScentAudience;
  label: string;
  title: string;
  accent: string;
  description: string;
}>[];

export function groupProductsByScentAudience(
  products: readonly StorefrontProduct[],
): Readonly<Record<ScentAudience, readonly StorefrontProduct[]>> {
  const groups: Record<ScentAudience, StorefrontProduct[]> = {
    men: [],
    women: [],
    unisex: [],
  };
  for (const product of products) {
    const audience = scentAudienceBySlug[product.slug];
    if (audience) groups[audience].push(product);
  }
  return groups;
}
