/**
 * Whether shoppers can see a perfume and, if not, what is missing. A plain
 * module, not "use server": callers check `catalog.view` first.
 *
 * "On website" repeats the rule of `loadPublishedProducts` in
 * apps/storefront/lib/public-catalog.ts; the integration test compares the two.
 * Everything else repeats what `findPublicationBlockers` needs before publishing.
 */
import { availableToOrder, db, sql } from "@perfume-aura/db";
import { likePattern } from "./commerce-search";
import { DEFAULT_PAGE_SIZE, pageOffset, paginatedResult, type PaginatedResult } from "./pagination";
import { statusWord, type StatusTone } from "./status-words";

type SQL = ReturnType<typeof sql>;

export const WEBSITE_STATES = ["on_website", "ready", "needs_work"] as const;
export type WebsiteStateCode = (typeof WEBSITE_STATES)[number];

export type WebsiteState = {
  state: WebsiteStateCode;
  label: string;
  tone: StatusTone;
  /** Short sentences; empty when the perfume is on the website or ready. */
  missing: string[];
};

export type WebsitePerfumeRow = WebsiteState & {
  productId: string;
  name: string;
  /** The name shoppers see, when it differs. */
  publicName: string | null;
  sizes: number[];
};

/** The sizes the website sells, as `isSellableSize` in apps/storefront/lib/public-catalog.ts. */
export const WEBSITE_SIZES_ML: readonly number[] = [30, 50, 100, 105];
export const WEBSITE_SIZE_NEEDED = "a 30, 50, 100 or 105 ml size";

/** What the website asks for, in the order the form asks for it. */
const websiteTexts = [
  ["public_name", "name"], ["public_slug", "web address"], ["short_description", "short description"],
  ["long_description", "long description"], ["scent_family", "scent family"], ["audience", "audience"],
  ["season", "season"], ["occasion", "occasion"], ["concentration", "concentration"], ["intensity", "intensity"],
  ["longevity_guidance", "how long it lasts"], ["sillage", "sillage"], ["ingredients", "ingredients"],
  ["usage_instructions", "how to use"], ["seo_title", "search title"], ["seo_description", "search description"],
] as const;
const websiteNotes = [["top_notes", "top notes"], ["heart_notes", "heart notes"], ["base_notes", "base notes"]] as const;

type Facts = {
  product_id: string;
  name: string;
  public_name: string | null;
  sizes: number[];
  state: WebsiteStateCode;
  missing: string[];
  empty_texts: string[];
  no_price: number;
  no_stock: number;
  no_price_or_stock: number;
  turned_off: number;
  no_cost: number;
};

const emptyTexts = sql.join([
  ...websiteTexts.map(([column, word]) => sql`CASE WHEN coalesce(btrim(publication.${sql.raw(column)}), '') = '' THEN ${word}::text END`),
  ...websiteNotes.map(([column, word]) => sql`CASE WHEN coalesce(cardinality(publication.${sql.raw(column)}), 0) = 0 THEN ${word}::text END`),
], sql`, `);
const hasEveryText = sql.join(
  [...websiteTexts, ...websiteNotes].map(([column]) => sql`publication.${sql.raw(column)} IS NOT NULL`),
  sql` AND `,
);

/** One row per perfume with its state and the codes of what is missing. */
function websiteFacts(where: SQL): SQL {
  return sql`
    SELECT facts.*,
      CASE
        WHEN is_on_website THEN 'on_website'
        WHEN cardinality(missing) = 0 THEN 'ready'
        ELSE 'needs_work'
      END AS state
    FROM (
      SELECT checked.*, array_remove(ARRAY[
        CASE WHEN NOT is_active THEN 'archived' END,
        CASE WHEN is_blocked THEN 'blocked' END,
        CASE WHEN cardinality(empty_texts) > 0 THEN 'texts' END,
        CASE WHEN NOT has_photo THEN 'photo' END,
        CASE WHEN has_photo AND NOT can_show_photo THEN 'photo_path' END,
        CASE WHEN has_photo AND NOT is_photo_approved THEN 'photo_approval' END,
        CASE WHEN active_sizes = 0 THEN 'no_size' END,
        CASE WHEN active_sizes > 0 AND sellable_sizes = 0 THEN 'other_size' END,
        CASE WHEN NOT has_shown_size AND no_price_or_stock > 0 THEN 'price_or_stock' END,
        CASE WHEN NOT has_shown_size AND turned_off > 0 THEN 'turned_off' END,
        CASE WHEN NOT is_published AND no_cost > 0 THEN 'cost' END,
        CASE WHEN is_published AND NOT is_approved THEN 'approval' END
      ], NULL) AS missing
      FROM (
        SELECT product.id AS product_id, product.name, publication.public_name, size.sizes,
          product.status = 'active' AS is_active,
          coalesce(publication.status = 'blocked', false) AS is_blocked,
          published.yes AS is_published,
          approved.yes AS is_approved,
          array_remove(ARRAY[${emptyTexts}], NULL) AS empty_texts,
          photo.has_photo, photo.can_show_photo,
          CASE WHEN published.yes THEN photo.is_main_approved ELSE photo.is_every_photo_approved END AS is_photo_approved,
          size.active_sizes, size.sellable_sizes, size.no_price, size.turned_off, size.no_cost,
          CASE WHEN published.yes THEN 0 ELSE size.no_stock END AS no_stock,
          CASE WHEN published.yes THEN size.no_price ELSE size.no_price_or_stock END AS no_price_or_stock,
          -- A size that shows is enough for a published perfume; publishing needs all of them.
          published.yes AND size.shown_sizes > 0 AS has_shown_size,
          product.status = 'active' AND published.yes AND ${hasEveryText} AND approved.yes
            AND photo.has_photo AND photo.can_show_photo AND photo.is_main_approved
            AND size.shown_sizes > 0 AS is_on_website
        FROM products AS product
        LEFT JOIN product_publications AS publication ON publication.product_id = product.id
        CROSS JOIN LATERAL (SELECT coalesce(publication.status = 'published', false) AS yes) AS published
        CROSS JOIN LATERAL (SELECT publication.legal_approved_at IS NOT NULL AND publication.legal_approval_reference IS NOT NULL
          AND publication.content_approved_at IS NOT NULL AND publication.content_approval_reference IS NOT NULL
          AND publication.media_approved_at IS NOT NULL AND publication.media_approval_reference IS NOT NULL
          AND publication.published_at IS NOT NULL AS yes) AS approved
        CROSS JOIN LATERAL (
          SELECT coalesce(bool_or(is_main), false) AS has_photo,
            coalesce(bool_or(is_main AND ((storage_key LIKE '/%' AND storage_key NOT LIKE '//%')
              OR storage_key ~* '^[a-z0-9][a-z0-9/_-]*[.](avif|jpe?g|png|webp)$')), false) AS can_show_photo,
            coalesce(bool_or(is_main AND is_approved), false) AS is_main_approved,
            coalesce(bool_and(is_approved AND btrim(alt_text) <> ''), false) AS is_every_photo_approved
          FROM (
            SELECT media.storage_key, media.alt_text,
              media.kind = 'pack' AND media.position = 0 AS is_main,
              media.approved_at IS NOT NULL AND media.approval_reference IS NOT NULL AS is_approved
            FROM product_media AS media WHERE media.product_id = product.id
          ) AS photos
        ) AS photo
        CROSS JOIN LATERAL (
          SELECT coalesce(array_agg(size_ml ORDER BY size_ml), '{}') AS sizes,
            count(*)::int AS active_sizes,
            count(*) FILTER (WHERE is_sellable)::int AS sellable_sizes,
            count(*) FILTER (WHERE is_sellable AND has_price AND is_for_sale)::int AS shown_sizes,
            count(*) FILTER (WHERE NOT has_price OR is_changed)::int AS no_price,
            count(*) FILTER (WHERE NOT has_stock)::int AS no_stock,
            count(*) FILTER (WHERE NOT has_price OR is_changed OR NOT has_stock)::int AS no_price_or_stock,
            count(*) FILTER (WHERE has_price AND NOT is_changed AND NOT is_for_sale)::int AS turned_off,
            count(*) FILTER (WHERE cost_cents <= 0)::int AS no_cost
          FROM (
            SELECT variant.size_ml, variant.cost_cents,
              variant.size_ml IN (${sql.raw(WEBSITE_SIZES_ML.join(", "))}) AS is_sellable,
              coalesce(price.amount_minor > 0 AND price.currency = 'INR' AND price.approved_at IS NOT NULL
                AND price.approval_reference IS NOT NULL, false) AS has_price,
              coalesce(price.amount_minor <> variant.retail_cents, false) OR variant.retail_cents <= 0 AS is_changed,
              coalesce(price.active, false) AS is_for_sale,
              ${availableToOrder(sql`variant.id`)} > 0 AS has_stock
            FROM product_variants AS variant
            LEFT JOIN variant_prices AS price ON price.variant_id = variant.id
            WHERE variant.product_id = product.id AND variant.status = 'active'
          ) AS variants
        ) AS size
        WHERE ${where}
      ) AS checked
    ) AS facts`;
}

const sizes = (total: number, one: string, many: string) => (total === 1 ? `1 size ${one}` : `${total} sizes ${many}`);

function priceOrStock(row: Facts): string {
  if (row.no_stock === 0) return sizes(row.no_price, "needs a price", "need a price");
  if (row.no_price === 0) return sizes(row.no_stock, "needs stock", "need stock");
  return sizes(row.no_price_or_stock, "needs a price or stock", "need a price or stock");
}

function emptyTextWords(texts: readonly string[]): string {
  return texts.length > 3 ? `Needs website text (${texts.length} fields empty)` : `Needs ${texts.join(", ")}`;
}

const missingWords: Readonly<Record<string, (row: Facts) => string>> = {
  archived: () => "Perfume is archived",
  blocked: () => "Marked as blocked",
  texts: (row) => emptyTextWords(row.empty_texts),
  photo: () => "Needs a photo",
  photo_path: () => "The photo cannot be shown; choose it again",
  photo_approval: () => "The photo needs your approval",
  no_size: () => "Needs a size",
  other_size: () => `Needs ${WEBSITE_SIZE_NEEDED}`,
  price_or_stock: priceOrStock,
  turned_off: (row) => sizes(row.turned_off, "is not for sale", "are not for sale"),
  cost: (row) => sizes(row.no_cost, "needs a cost", "need a cost"),
  approval: () => "Needs your approval again",
};

function toWebsiteState(row: Facts): WebsiteState {
  return {
    state: row.state,
    ...statusWord("website", row.state),
    missing: row.state === "needs_work" ? row.missing.map((code) => missingWords[code]!(row)) : [],
  };
}

async function readFacts(query: SQL): Promise<Facts[]> {
  const { rows } = await db.execute<Facts>(query);
  return rows;
}

/** One query for a page of perfumes, whatever their number. */
export async function readWebsiteStates(productIds: readonly string[]): Promise<ReadonlyMap<string, WebsiteState>> {
  if (productIds.length === 0) return new Map();
  const ids = sql.join(productIds.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = await readFacts(websiteFacts(sql`product.id IN (${ids})`));
  return new Map(rows.map((row) => [row.product_id, toWebsiteState(row)]));
}

export async function readWebsiteState(productId: string): Promise<WebsiteState | null> {
  return (await readWebsiteStates([productId])).get(productId) ?? null;
}

export function parseWebsiteState(value: string | undefined): WebsiteStateCode | undefined {
  return WEBSITE_STATES.find((state) => state === value);
}

/** How many active perfumes each tab of the website list holds. */
export async function readWebsiteStateCounts(): Promise<Record<WebsiteStateCode, number>> {
  const { rows } = await db.execute<{ state: WebsiteStateCode; total: number }>(sql`
    SELECT state, count(*)::int AS total
    FROM (${websiteFacts(sql`product.status = 'active'`)}) AS perfume GROUP BY state`);
  const counts = { on_website: 0, ready: 0, needs_work: 0 };
  for (const row of rows) counts[row.state] = Number(row.total);
  return counts;
}

/** One page of perfumes for the website list; archived ones are left out. */
export async function readWebsitePerfumes(input: Readonly<{
  search: string;
  state?: WebsiteStateCode | undefined;
  page: number;
}>): Promise<PaginatedResult<WebsitePerfumeRow>> {
  const pattern = likePattern(input.search);
  const facts = websiteFacts(pattern
    ? sql`product.status = 'active' AND (product.name ILIKE ${pattern} OR publication.public_name ILIKE ${pattern})`
    : sql`product.status = 'active'`);
  const inState = input.state ? sql`state = ${input.state}` : sql`true`;
  const [rows, totals] = await Promise.all([
    readFacts(sql`SELECT * FROM (${facts}) AS perfume WHERE ${inState}
      ORDER BY lower(name), product_id
      LIMIT ${DEFAULT_PAGE_SIZE} OFFSET ${pageOffset(input.page, DEFAULT_PAGE_SIZE)}`),
    db.execute<{ total: number }>(sql`SELECT count(*)::int AS total FROM (${facts}) AS perfume WHERE ${inState}`),
  ]);
  return paginatedResult(
    rows.map((row) => ({
      productId: row.product_id,
      name: row.name,
      publicName: row.public_name && row.public_name !== row.name ? row.public_name : null,
      sizes: row.sizes,
      ...toWebsiteState(row),
    })),
    Number(totals.rows[0]?.total ?? 0),
    input.page,
    DEFAULT_PAGE_SIZE,
  );
}
