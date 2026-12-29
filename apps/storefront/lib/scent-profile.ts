// Scent guide tags for each Inspired scent. Every value describes the original
// fragrance the scent references, as researched in December 2026:
// - families: the two strongest accords from the reference's fragrance
//   encyclopedia entry, mapped to the shop's twelve families;
// - weather: "warm" when spring or summer is among its best-suited seasons,
//   "cool" when autumn or winter is;
// - moments: "day" and "evening" from its day and night wearer votes.
// Most rows use community season and day/night votes; the cut-off for a
// "best-suited" season ranged from 45% to 60% of the top season's votes. A few
// use a retailer or review statement instead: Versace Pour Homme, Prada Luna
// Rossa and Ralph Lauren Polo Sport. Signature and Unknown scents have no
// reference to research, and references whose evidence matched a different
// version than the one sold stay pending for an owner decision. Four rows keep
// their families but hold weather and moments because their sources disagree
// or are too thin. Y and Gucci Bloom have families only, from the maker's own page.

export const scentFamilies = [
  "fresh",
  "citrus",
  "aquatic",
  "floral",
  "fruity",
  "woody",
  "amber",
  "spicy",
  "gourmand",
  "oud",
  "leather",
  "musky",
] as const;
export type ScentFamily = (typeof scentFamilies)[number];

export const scentWeathers = ["warm", "cool"] as const;
export type ScentWeather = (typeof scentWeathers)[number];

export const scentMoments = ["day", "evening"] as const;
export type ScentMoment = (typeof scentMoments)[number];

export type ScentProfile = Readonly<{
  families: readonly ScentFamily[];
  weather: readonly ScentWeather[];
  moments: readonly ScentMoment[];
}>;

export const scentProfileBySlug: Readonly<Record<string, ScentProfile>> = {
  "inspired-by-bvlgari-tygar": { families: ["citrus", "musky"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-dior-sauvage": { families: ["fresh", "spicy"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-louis-vuitton-afternoon-swim": { families: ["citrus", "fresh"], weather: ["warm"], moments: ["day"] },
  "inspired-by-creed-green-irish-tweed": { families: ["fresh", "aquatic"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-creed-aventus": { families: ["fruity", "woody"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-rasasi-hawas-for-him": { families: ["fruity", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-roja-parfums-elysium-pour-homme": { families: ["citrus", "fresh"], weather: ["warm"], moments: ["day"] },
  "inspired-by-emporio-armani-stronger-with-you": { families: ["gourmand", "amber"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-gissah-hudson-valley": { families: ["amber", "spicy"], weather: [], moments: [] },
  "inspired-by-gucci-flora": { families: ["floral", "fruity"], weather: ["warm"], moments: ["day"] },
  "inspired-by-xerjoff-alexandria-ii": { families: ["woody", "amber"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-ajmal-aurum": { families: ["floral", "fruity"], weather: [], moments: [] },
  "inspired-by-nasomatto-black-afgano": { families: ["amber", "woody"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-giorgio-armani-acqua-di-gio": { families: ["aquatic", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-azzaro-chrome": { families: ["citrus", "fresh"], weather: ["warm"], moments: ["day"] },
  "inspired-by-versace-pour-homme": { families: ["fresh", "citrus"], weather: ["warm"], moments: ["day", "evening"] },
  "inspired-by-ralph-lauren-polo-sport": { families: ["fresh", "aquatic"], weather: ["warm"], moments: ["day"] },
  "inspired-by-chanel-bleu-de-chanel": { families: ["woody", "fresh"], weather: [], moments: [] },
  "inspired-by-prada-luna-rossa": { families: ["fresh", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-calvin-klein-ck-one": { families: ["citrus", "fresh"], weather: ["warm"], moments: ["day"] },
  "inspired-by-al-rehab-blue": { families: ["fruity", "fresh"], weather: [], moments: [] },
  "inspired-by-rasasi-hawas-ice": { families: ["fresh", "fruity"], weather: ["warm"], moments: ["day"] },
  "inspired-by-bvlgari-aqva-pour-homme": { families: ["aquatic", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-ralph-lauren-polo-blue": { families: ["fresh", "aquatic"], weather: ["warm"], moments: ["day"] },
  "inspired-by-davidoff-cool-water-woman": { families: ["floral", "aquatic"], weather: ["warm"], moments: ["day"] },
  "inspired-by-davidoff-cool-water": { families: ["fresh", "aquatic"], weather: ["warm"], moments: ["day"] },
  "inspired-by-versace-bright-crystal": { families: ["floral", "fruity"], weather: ["warm"], moments: ["day"] },
  "inspired-by-cristiano-ronaldo-cr7": { families: ["fresh", "spicy"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-dunhill-icon": { families: ["woody", "fresh"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-diptyque-tam-dao": { families: ["woody", "musky"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-rabanne-1-million-lucky": { families: ["woody", "gourmand"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-carolina-herrera-212-men": { families: ["woody", "citrus"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-carolina-herrera-212-vip-men": { families: ["spicy", "woody"], weather: ["warm", "cool"], moments: ["evening"] },
  "inspired-by-azzaro-the-most-wanted": { families: ["amber", "spicy"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-tom-ford-oud-wood": { families: ["woody", "oud"], weather: ["warm", "cool"], moments: ["evening"] },
  "inspired-by-jimmy-choo-i-want-choo": { families: ["floral", "amber"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-burberry-her": { families: ["fruity", "gourmand"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-rabanne-1-million": { families: ["spicy", "amber"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-giorgio-armani-si-passione": { families: ["fruity", "floral"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-ralph-lauren-polo-sport-woman": { families: ["fresh", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-jean-paul-gaultier-ultra-male": { families: ["amber", "gourmand"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-viktor-rolf-flowerbomb": { families: ["floral", "amber"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-chanel-coco": { families: ["amber", "spicy"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-rabanne-invictus": { families: ["aquatic", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-yves-saint-laurent-libre": { families: ["floral", "fresh"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-xerjoff-erba-pura": { families: ["fruity", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-maison-francis-kurkdjian-baccarat-rouge-540": { families: ["amber", "woody"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-louis-vuitton-ombre-nomade": { families: ["oud", "amber"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-prada-candy": { families: ["gourmand", "amber"], weather: ["cool"], moments: ["day"] },
  "inspired-by-tom-ford-black-orchid": { families: ["amber", "spicy"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-dior-homme-intense": { families: ["floral", "woody"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-parfums-de-marly-delina": { families: ["floral", "fruity"], weather: ["warm"], moments: ["day"] },
  "inspired-by-al-rehab-choco-musk": { families: ["gourmand", "amber"], weather: ["cool"], moments: ["day", "evening"] },
  "inspired-by-rabanne-1-million-elixir": { families: ["gourmand", "fruity"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-narciso-rodriguez-for-her": { families: ["musky", "floral"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-carolina-herrera-good-girl": { families: ["amber", "floral"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-yves-saint-laurent-black-opium": { families: ["gourmand", "amber"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-hermes-terre-dhermes": { families: ["woody", "citrus"], weather: ["warm", "cool"], moments: ["day"] },
  "inspired-by-tom-ford-tobacco-vanille": { families: ["amber", "gourmand"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-victorias-secret-bombshell": { families: ["fruity", "floral"], weather: ["warm"], moments: ["day"] },
  "inspired-by-bvlgari-man-in-black": { families: ["spicy", "amber"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-versace-dylan-blue-pour-homme": { families: ["fresh", "citrus"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-tom-ford-ombre-leather": { families: ["leather", "spicy"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-dior-purple-oud": { families: ["oud", "citrus"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-lattafa-yara-candy": { families: ["gourmand", "fruity"], weather: ["warm"], moments: ["day"] },
  "inspired-by-lattafa-khamrah": { families: ["amber", "spicy"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-ajmal-wisal": { families: ["floral", "spicy"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-lattafa-khamrah-qahwa": { families: ["gourmand", "spicy"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-rasasi-daarej-pour-homme": { families: ["amber", "spicy"], weather: ["warm", "cool"], moments: ["day", "evening"] },
  "inspired-by-al-rehab-sabaya": { families: ["floral", "citrus"], weather: ["warm"], moments: ["day"] },
  "inspired-by-gissah-imperial-valley": { families: ["oud", "fresh"], weather: ["cool"], moments: ["evening"] },
  "inspired-by-yves-saint-laurent-y": { families: ["fresh", "woody"], weather: [], moments: [] },
  "inspired-by-gucci-bloom": { families: ["floral"], weather: [], moments: [] },
};

export const pendingScentProfileSlugs: readonly string[] = [
  "inspired-by-calvin-klein-escape",
  "heaven-rose",
  "rose-elegance",
  "hugo-boss",
  "inspired-by-jean-paul-gaultier-scandal",
  "inspired-by-armaf-club-de-nuit",
  "inspired-by-burberry-weekend",
  "oud-of-aura",
  "arabian-oud",
  "leather-noir",
  "amber-al-oud",
  "inspired-by-gucci-guilty",
  "white-oud",
  "candy-oud",
  "coffee",
  "oud-mumtaz",
  "inspired-by-cristiano-ronaldo-cr7-sport",
  "fawake",
  "mysore-sandal",
  "oud-saffron",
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
