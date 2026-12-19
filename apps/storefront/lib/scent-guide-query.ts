import {
  scentFamilies,
  scentMoments,
  scentProfileBySlug,
  scentWeathers,
  type ScentFamily,
  type ScentMoment,
  type ScentWeather,
} from "./scent-profile";

export type ScentGuideQuery = Readonly<{
  family: ScentFamily | null;
  weather: ScentWeather | null;
  moment: ScentMoment | null;
}>;

export type ScentGuideAxis = keyof ScentGuideQuery;

export const emptyScentGuideQuery: ScentGuideQuery = {
  family: null,
  weather: null,
  moment: null,
};

export const scentFamilyDetails: Readonly<
  Record<ScentFamily, Readonly<{ label: string; swatch: string; description: string }>>
> = {
  fresh: { label: "Fresh", swatch: "#cfe0c3", description: "Clean, aromatic and airy, like herbs, lavender and crisp air." },
  citrus: { label: "Citrus", swatch: "#e9dfa6", description: "Bright and sparkling: bergamot, lemon, mandarin, grapefruit." },
  aquatic: { label: "Aquatic", swatch: "#a9c9d4", description: "Marine, watery and cool, with a sea-breeze feel." },
  floral: { label: "Floral", swatch: "#e7a7a0", description: "Flowers at the centre, from light petals to rich bouquets." },
  fruity: { label: "Fruity", swatch: "#e48b6a", description: "Juicy fruit such as apple, pineapple, berries and pear." },
  woody: { label: "Woody", swatch: "#8a6a45", description: "Dry or creamy woods like cedar, vetiver and sandalwood." },
  amber: { label: "Amber", swatch: "#b0702e", description: "Warm and resinous, with amber, vanilla and soft balsams." },
  spicy: { label: "Spicy", swatch: "#a5482b", description: "Pepper, cardamom, cinnamon and other warm spices." },
  gourmand: { label: "Gourmand", swatch: "#7a3b1d", description: "Edible sweetness: vanilla, caramel, coffee, chocolate." },
  oud: { label: "Oud", swatch: "#4a2f22", description: "Deep, smoky agarwood, often with rose or saffron." },
  leather: { label: "Leather", swatch: "#3a2a20", description: "Smooth or smoky leather, often with tobacco or woods." },
  musky: { label: "Musky", swatch: "#d9cbb8", description: "Soft, skin-like musks that feel close and clean." },
};

export const scentWeatherLabels: Readonly<Record<ScentWeather, string>> = {
  warm: "Warm weather",
  cool: "Cool weather",
};

export const scentMomentLabels: Readonly<Record<ScentMoment, string>> = {
  day: "Daytime",
  evening: "Evening",
};

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function pick<T extends string>(options: readonly T[], value: string | undefined): T | null {
  return options.find((option) => option === value) ?? null;
}

export function parseScentGuideQuery(
  params: Readonly<Record<string, string | string[] | undefined>>,
): ScentGuideQuery {
  return {
    family: pick(scentFamilies, single(params.family)),
    weather: pick(scentWeathers, single(params.weather)),
    moment: pick(scentMoments, single(params.moment)),
  };
}

export function isScentGuideQueryActive(query: ScentGuideQuery): boolean {
  return query.family != null || query.weather != null || query.moment != null;
}

export function scentGuideHref(query: ScentGuideQuery): string {
  const params = new URLSearchParams();
  if (query.family) params.set("family", query.family);
  if (query.weather) params.set("weather", query.weather);
  if (query.moment) params.set("moment", query.moment);
  const search = params.toString();
  return search ? `/fragrance-guide?${search}` : "/fragrance-guide";
}

function matches(slug: string, query: ScentGuideQuery): boolean {
  const profile = scentProfileBySlug[slug];
  if (!profile) return false;
  if (query.family && !profile.families.includes(query.family)) return false;
  if (query.weather && !profile.weather.includes(query.weather)) return false;
  if (query.moment && !profile.moments.includes(query.moment)) return false;
  return true;
}

// Scents led by the chosen family come before those where it is the second
// accord; otherwise the catalog order is kept.
export function selectScentGuideProducts<T extends Readonly<{ slug: string }>>(
  products: readonly T[],
  query: ScentGuideQuery,
): T[] {
  const selected = products.filter((product) => matches(product.slug, query));
  if (!query.family) return selected;
  const family = query.family;
  const leads = (product: T) => scentProfileBySlug[product.slug]?.families[0] === family;
  return [...selected.filter(leads), ...selected.filter((product) => !leads(product))];
}

export function countScentGuideOption<A extends ScentGuideAxis>(
  products: readonly Readonly<{ slug: string }>[],
  query: ScentGuideQuery,
  axis: A,
  value: NonNullable<ScentGuideQuery[A]>,
): number {
  const next = { ...query, [axis]: value };
  return products.filter((product) => matches(product.slug, next)).length;
}

export function describeScentGuideQuery(query: ScentGuideQuery): string {
  const family = query.family ? `${scentFamilyDetails[query.family].label} scents` : "Scents";
  const parts = [
    query.weather ? `for ${scentWeatherLabels[query.weather].toLowerCase()}` : null,
    query.moment ? `for ${query.moment === "day" ? "daytime" : "the evening"}` : null,
  ].filter((part): part is string => part != null);
  return [family, parts.join(" and ")].filter(Boolean).join(" ");
}
