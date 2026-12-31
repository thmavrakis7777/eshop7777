import "server-only";
import { unstable_cache } from "next/cache";
import { STOREFRONT_DATA_REVALIDATE } from "@/lib/cache-lifetime";
import { sql } from "@/lib/db/client";
import { PRODUCT_IMAGE_BUCKET, publicImageUrl } from "@/lib/storage/urls";
import { CACHE_TAGS } from "@/lib/db/content";
import type { Product, ProductCharacteristics, Tone } from "@/lib/types";

// Invalidated by product saves/deletes (catalog-actions.ts) and search
// synonym saves/deletes (settings-actions.ts).
export const SEARCH_CACHE_TAG = "search-catalog";
// Invalidated by an order: the search results' stock, and nothing else.
// SEARCH_CACHE_TAG also marks every product and category page (slug list,
// filter bounds), so using it there re-rendered the whole shop per sale.
export const SEARCH_STOCK_CACHE_TAG = "search-stock";

/**
 * Every catalog read, as SQL. Replaces the HTTP round trips to Medusa's
 * Store API that lib/data/products.ts used to make — including the
 * `getDefaultRegionId()` call that preceded literally every catalog query
 * just to answer "we sell in euros".
 *
 * These functions return DOMAIN types (lib/types.ts), never row shapes, so
 * lib/data/* stays a thin pass-through and no component ever sees a column
 * name. Same boundary discipline as the Medusa adapter it replaces.
 */

const TONES: Tone[] = ["clay", "sage", "stone", "linen"];

// Admin-configurable (Settings → Content → Γενικά, "new_arrival_window_days"
// on shop.site_setting) — this default only covers a fresh/missing settings
// row, matching the hardcoded value this setting replaced. Exported so
// lib/admin/cms.ts's getAdminSiteSettings falls back to the same number
// instead of re-typing "30" a second time.
export const NEW_ARRIVAL_WINDOW_DAYS_DEFAULT = 30;

// Cached like getSiteSettings (same tag, so a settings save invalidates both
// together): a live singleton-row read on every catalog query would be
// unnecessary for a value that only changes when an admin edits it.
export const getNewArrivalWindowDays = unstable_cache(
  async (): Promise<number> => {
    const rows = await sql<{ new_arrival_window_days: number }[]>`
      SELECT new_arrival_window_days FROM shop.site_setting LIMIT 1`;
    return rows[0]?.new_arrival_window_days ?? NEW_ARRIVAL_WINDOW_DAYS_DEFAULT;
  },
  ["new-arrival-window-days"],
  { revalidate: STOREFRONT_DATA_REVALIDATE, tags: [CACHE_TAGS.siteSettings] }
);

/**
 * The two dynamic-collection membership rules, defined ONCE.
 *
 * Both the storefront listings (/prosfores, /nea-afiksi) and the admin's
 * dynamic views import these, so "what counts as on sale" cannot mean one
 * thing in the shop and another in the dashboard. Both assume the product
 * table is aliased `p`.
 *
 * SALE: at least one ACTIVE variant whose compare-at price is strictly above
 * its selling price. Strictly above matters — an equal compare-at price is a
 * price that was never reduced, not a 0% discount, and must not qualify.
 * Derived entirely from stored pricing; there is no "on sale" flag to fall
 * out of sync with the numbers customers actually see.
 */
export const SALE_PREDICATE = sql`
  EXISTS (
    SELECT 1 FROM shop.product_variant v
     WHERE v.product_id = p.id
       AND v.is_active
       AND v.compare_at_price_cents IS NOT NULL
       AND v.compare_at_price_cents > v.price_cents
  )`;

/**
 * NEW ARRIVAL: created inside the window, OR flagged with the pre-existing
 * `is_new_override` column. The override is not a duplicate system — it was
 * already in the schema and is how an operator keeps a product badged "Νέο"
 * past the automatic window (a slow-moving line, a delayed launch). It can
 * only ever ADD a product, never remove one that genuinely is new, so it
 * cannot contradict the date logic.
 *
 * The window itself is read live from shop.site_setting (subquery, not a JS
 * parameter) so every caller — including the two in lib/admin/products.ts —
 * gets the admin-configured value with no change on their end.
 */
export const NEW_ARRIVAL_PREDICATE = sql`
  (p.is_new_override
   OR p.created_at >= now() - make_interval(days =>
        COALESCE((SELECT new_arrival_window_days FROM shop.site_setting LIMIT 1),
                  ${NEW_ARRIVAL_WINDOW_DAYS_DEFAULT})))`;

/**
 * A variant is purchasable right now, ignoring any specific requested
 * quantity — same rule as isVariantAvailable() above, expressed in SQL for
 * the three queries that need it as a WHERE/aggregate condition rather than
 * a JS boolean: the category "in stock" filter, this file's own
 * out-of-stock facet, and the admin product list's "out of stock"/"low
 * stock" filters. Always assumes the variant table is aliased `v`.
 *
 * Deliberately NOT the same rule completeOrder's stock check uses
 * (lib/db/checkout.ts, via lib/stock.ts isQuantityAvailable) — that one
 * checks a specific cart quantity against a locked row, not a general "can
 * this be bought at all" yes/no, and merging the two would change what each
 * one means. Here allow_backorder («Κατόπιν παραγγελίας») counts as buyable:
 * such a variant at stock 0 can still be ordered.
 */
export const VARIANT_AVAILABLE_PREDICATE = sql`(v.allow_backorder OR v.stock_quantity > 0)`;

/**
 * A "real" (non-cancelled) order — the one exclusion every revenue/order-count
 * figure in the codebase already applies, now in one place instead of
 * independently re-typed in lib/admin/dashboard.ts and
 * lib/admin/customers.ts. No table prefix: every
 * current use has exactly one table with a `status` column in scope
 * (shop.orders, aliased or not), so it resolves correctly either way.
 */
export const LIVE_ORDER_PREDICATE = sql`status <> 'cancelled'`;

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i);
  return h;
}

export function toneFor(handle: string): Tone {
  return TONES[Math.abs(hash(handle)) % TONES.length];
}

// Small, deliberately incomplete lookup for the manufacturing origins likely
// to appear on a Greek home-goods catalog — not a full ISO-3166 table. Falls
// back to the raw code so an unmapped country still displays something.
const COUNTRY_NAMES_EL: Record<string, string> = {
  gr: "Ελλάδα", it: "Ιταλία", de: "Γερμανία", fr: "Γαλλία", es: "Ισπανία",
  pt: "Πορτογαλία", nl: "Ολλανδία", tr: "Τουρκία", cn: "Κίνα", in: "Ινδία",
  pl: "Πολωνία", gb: "Ηνωμένο Βασίλειο",
};

type VariantRow = {
  id: string;
  title: string;
  sku: string | null;
  ean: string | null;
  price_cents: number;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  allow_backorder: boolean;
  swatch_hex: string | null;
  image_path: string | null;
};

type ProductRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  created_at: Date;
  is_new_override: boolean;
  brand: string | null;
  // Sold by length (0044) — NULL for products sold by the piece.
  length_step_cm: number | null;
  length_min_cm: number | null;
  length_max_cm: number | null;
  material: string | null;
  weight_grams: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  diameter_cm: number | null;
  origin_country: string | null;
  category_slug: string | null;
  category_no_courier: boolean | null;
  image_path: string | null;
  variants: VariantRow[];
  min_price_cents: number | null;
};

// Money crosses this boundary in whole euros, matching lib/types.ts's Money
// and what formatPrice() expects. Cents exist only inside the database.
const toEuros = (cents: number) => cents / 100;

function toCharacteristics(r: ProductRow): ProductCharacteristics | null {
  const c: ProductCharacteristics = {
    ...(r.material ? { material: r.material } : {}),
    ...(r.weight_grams != null ? { weightGrams: r.weight_grams } : {}),
    ...(r.length_cm != null ? { lengthCm: Number(r.length_cm) } : {}),
    ...(r.width_cm != null ? { widthCm: Number(r.width_cm) } : {}),
    ...(r.height_cm != null ? { heightCm: Number(r.height_cm) } : {}),
    ...(r.diameter_cm != null ? { diameterCm: Number(r.diameter_cm) } : {}),
    ...(r.origin_country
      ? { originCountry: COUNTRY_NAMES_EL[r.origin_country.toLowerCase()] ?? r.origin_country }
      : {}),
  };
  return Object.keys(c).length > 0 ? c : null;
}

// A variant is purchasable unless stock has run out and backorders are off.
// Same rule the order-completion transaction enforces server-side — this is
// the UI-layer prediction of it, not a replacement for it.
const isVariantAvailable = (v: VariantRow) => v.allow_backorder || v.stock_quantity > 0;

function isNewArrival(r: ProductRow, windowDays: number): boolean {
  if (r.is_new_override) return true;
  // Fractional comparison, not daysSince()'s clamped whole-day floor: this
  // decides a boolean "new" badge (never displays a day count, so the -1
  // display bug this file's daysSince() exists for cannot occur here), and
  // must keep matching NEW_ARRIVAL_PREDICATE's SQL boundary exactly
  // (`created_at >= now() - N days`, a continuous cutoff) rather than
  // widening it by rounding down to whole days.
  const ageDays = (Date.now() - new Date(r.created_at).getTime()) / 86_400_000;
  return ageDays <= windowDays;
}

export function toDomainProduct(r: ProductRow, newArrivalWindowDays: number): Product {
  const variants = r.variants.map((v) => ({
    id: v.id,
    title: v.title,
    price: { amount: toEuros(v.price_cents), currencyCode: "EUR" as const },
    inventoryQuantity: v.stock_quantity,
    code: v.sku,
    ...(v.ean ? { ean: v.ean } : {}),
    isAvailable: isVariantAvailable(v),
    allowBackorder: v.allow_backorder,
    ...(v.swatch_hex ? { swatchHex: v.swatch_hex } : {}),
    ...(v.image_path ? { imageUrl: publicImageUrl(v.image_path) ?? undefined } : {}),
  }));

  const first = r.variants[0];
  const amount = first ? toEuros(first.price_cents) : 0;
  const compareAt = first?.compare_at_price_cents ?? null;
  const onSale = compareAt != null && compareAt > (first?.price_cents ?? 0);

  const prices = r.variants.map((v) => v.price_cents);
  const minCents = prices.length ? Math.min(...prices) : 0;
  const maxCents = prices.length ? Math.max(...prices) : 0;
  const priceRange = minCents !== maxCents
    ? {
        min: { amount: toEuros(minCents), currencyCode: "EUR" as const },
        max: { amount: toEuros(maxCents), currencyCode: "EUR" as const },
      }
    : undefined;

  return {
    id: r.id,
    title: r.title,
    handle: r.slug,
    categoryHandle: r.category_slug ?? "",
    shortDescription: r.description ?? "",
    price: { amount, currencyCode: "EUR" },
    compareAtPrice: onSale ? { amount: toEuros(compareAt), currencyCode: "EUR" } : undefined,
    priceRange,
    // One badge per card: «Προσφορά» wins over «Νέο». Two stacked labels on
    // every discounted product read as noise, and the price strike-through
    // already tells the shopper more than "new" would.
    badges: onSale ? ["sale"] : isNewArrival(r, newArrivalWindowDays) ? ["new"] : [],
    variants,
    placeholderTone: toneFor(r.slug),
    imageUrl: publicImageUrl(r.image_path),
    code: variants[0]?.code ?? null,
    isAvailable: variants.some((v) => v.isAvailable),
    characteristics: toCharacteristics(r),
    ...(r.brand ? { brand: r.brand } : {}),
    ...(r.length_step_cm != null && r.length_min_cm != null && r.length_max_cm != null
      ? { length: { stepCm: r.length_step_cm, minCm: r.length_min_cm, maxCm: r.length_max_cm } }
      : {}),
    ...(r.category_no_courier ? { noCourier: true as const } : {}),
  };
}

// The one product projection, reused by every query below. Variants come back
// as an aggregated JSON array rather than as joined rows, so a product with
// three variants is one row, not three — no client-side de-duplication.
const productFields = sql`
  p.id, p.slug, p.title, p.description, p.created_at, p.is_new_override,
  p.brand, p.material, p.weight_grams, p.length_cm, p.width_cm, p.height_cm, p.diameter_cm, p.origin_country,
  p.length_step_cm, p.length_min_cm, p.length_max_cm,
  c.slug AS category_slug, c.no_courier AS category_no_courier,
  (SELECT i.storage_path FROM shop.product_image i
    WHERE i.product_id = p.id ORDER BY i.position LIMIT 1) AS image_path,
  COALESCE((
    SELECT json_agg(json_build_object(
      'id', v.id, 'title', v.title, 'sku', v.sku, 'ean', v.ean,
      'price_cents', v.price_cents,
      'compare_at_price_cents', v.compare_at_price_cents,
      'stock_quantity', v.stock_quantity,
      'allow_backorder', v.allow_backorder,
      'swatch_hex', v.swatch_hex,
      -- The colour's photo (0043) — one path per variant, NULL for every
      -- variant that isn't a colour, so cards stay one row per product.
      'image_path', (SELECT i.storage_path FROM shop.product_image i WHERE i.id = v.image_id)
    ) ORDER BY v.position, v.created_at)
    FROM shop.product_variant v WHERE v.product_id = p.id AND v.is_active
  ), '[]'::json) AS variants,
  (SELECT MIN(v.price_cents) FROM shop.product_variant v
    WHERE v.product_id = p.id AND v.is_active) AS min_price_cents
`;

export type ProductSort = "newest" | "title-asc" | "price-asc" | "price-desc";

// Category-listing filters. Every field is optional and additive (AND'd
// together) — an absent field means "don't filter on this." Values are
// validated against that category's own CategoryFacets before ever reaching
// here (see parseFilters in lib/search-params.ts), so this layer trusts its
// input the same way orderBy() trusts its whitelisted sort value.
export type CategoryFilters = {
  minPriceCents?: number;
  maxPriceCents?: number;
  inStockOnly?: boolean;
  material?: string[];
  origin?: string[];
  // Reuses SALE_PREDICATE — the same "on sale" definition getSaleProductsPaged
  // (/prosfores) uses site-wide — scoped to one category via the same
  // whereFilters() pipeline every other facet already goes through. Powers
  // the mega-menu promo's "discounted products in this category" CTA
  // (?sale=1) without a second, category-scoped definition of "on sale."
  saleOnly?: boolean;
  // «Κατηγορία» ticks (?cat=…): slugs of subcategories of the listing's own
  // category, each counting with its whole subtree; a product matches if it
  // is in any of them. Validated against the category's real children in
  // parseFilters; here only ever a bound array parameter, ANDed with the
  // listing's own subtree, so a forged slug can only narrow the result.
  categories?: string[];
};

// What's actually worth offering as a filter for one category (+ its
// descendants) right now — computed from real data, never a fixed list.
// `materials`/`origins` are omitted (empty array) unless at least 2 distinct
// values exist among in-scope products: a facet with only one possible value
// can't narrow anything, so showing it would be exactly the "meaningless
// filter" the storefront must not display.
export type CategoryFacets = {
  priceMinCents: number | null;
  priceMaxCents: number | null;
  hasOutOfStock: boolean;
  materials: string[];
  // Products (not variants — a 3-colour product counts once) per material in
  // this category, shown next to each «Υλικό» tick box like the «Κατηγορία»
  // counts already are. Optional so test fixtures without it stay valid.
  materialCounts?: Record<string, number>;
  origins: { code: string; label: string }[];
};

function whereFilters(f: CategoryFilters | undefined) {
  const filters = f ?? {};
  return sql`
    ${filters.minPriceCents != null
      ? sql`AND (SELECT MIN(v.price_cents) FROM shop.product_variant v
                  WHERE v.product_id = p.id AND v.is_active) >= ${filters.minPriceCents}`
      : sql``}
    ${filters.maxPriceCents != null
      ? sql`AND (SELECT MIN(v.price_cents) FROM shop.product_variant v
                  WHERE v.product_id = p.id AND v.is_active) <= ${filters.maxPriceCents}`
      : sql``}
    ${filters.inStockOnly
      ? sql`AND EXISTS (SELECT 1 FROM shop.product_variant v
                          WHERE v.product_id = p.id AND v.is_active
                            AND ${VARIANT_AVAILABLE_PREDICATE})`
      : sql``}
    ${filters.material && filters.material.length > 0
      ? sql`AND p.material = ANY(${filters.material})`
      : sql``}
    ${filters.origin && filters.origin.length > 0
      ? sql`AND p.origin_country = ANY(${filters.origin})`
      : sql``}
    ${filters.saleOnly ? sql`AND ${SALE_PREDICATE}` : sql``}
    ${filters.categories && filters.categories.length > 0
      ? sql`AND EXISTS (
              WITH RECURSIVE picked AS (
                SELECT id FROM shop.category WHERE slug = ANY(${filters.categories}) AND is_active
                UNION ALL
                -- Same combined edges as the listing's own subtree walk.
                SELECT c.id
                  FROM picked t
                  JOIN (
                    SELECT id, parent_id AS parent FROM shop.category WHERE is_active
                    UNION ALL
                    SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
                  ) edges ON edges.parent = t.id
                  JOIN shop.category c ON c.id = edges.id AND c.is_active
              )
              SELECT 1 FROM picked
               WHERE picked.id = p.category_id
                  OR picked.id IN (SELECT category_id FROM shop.product_extra_category WHERE product_id = p.id)
            )`
      : sql``}
  `;
}

// Whitelisted fragments — the sort value never reaches SQL as a string.
// Greek titles sort with the ICU el-GR collation (verified available on this
// database), not byte order, so "Άλφα" lands where a Greek reader expects.
function orderBy(sort: ProductSort) {
  switch (sort) {
    case "title-asc": return sql`ORDER BY p.title COLLATE "el-GR-x-icu" ASC`;
    case "price-asc": return sql`ORDER BY min_price_cents ASC NULLS LAST, p.title COLLATE "el-GR-x-icu"`;
    case "price-desc": return sql`ORDER BY min_price_cents DESC NULLS LAST, p.title COLLATE "el-GR-x-icu"`;
    default: return sql`ORDER BY p.created_at DESC`;
  }
}

// Spare parts («Ανταλλακτικά Συσκευών» under Υγραέριο) always come after the
// products themselves in a default order (owner, 2026-12-31). By slug prefix,
// so another «Ανταλλακτικά …» category gets the same place. Needs the
// product's own category joined as `c`; false sorts before true.
const IS_SPARE_PART = sql`COALESCE(c.slug LIKE 'antallaktik%', false)`;

// Category listings' default order («Προεπιλογή»): sold-out products (no
// active variant that can be bought — VARIANT_AVAILABLE_PREDICATE, the same
// rule as the storefront's isAvailable) after everything that can be bought.
// They stay listed and indexable — just not ahead of what a shopper can
// actually order. Within each of those two groups: the products the owner
// placed for this category (Admin → Κατηγορίες → «Σειρά προϊόντων»,
// shop.category_product_position joined as `cpp`) in their order, then every
// unplaced product newest first — exactly the old order when the category has
// no placed products. Default sort only: a price/title sort the shopper
// picked is honored exactly as chosen.
const SOLD_OUT_LAST_MANUAL_THEN_NEWEST = sql`
  ORDER BY NOT EXISTS (
    SELECT 1 FROM shop.product_variant v
     WHERE v.product_id = p.id AND v.is_active AND ${VARIANT_AVAILABLE_PREDICATE}
  ), cpp.position ASC NULLS LAST, ${IS_SPARE_PART}, pc.path ASC, own_cpp.position ASC NULLS LAST, p.created_at DESC`;

// The same order with the products ticked «Best sellers» lifted to the top
// of each group — for a homepage showcase set to «Best sellers πρώτα». The
// rest of the category still follows, so nothing is ever shown short.
const SOLD_OUT_LAST_BEST_SELLERS_MANUAL_THEN_NEWEST = sql`
  ORDER BY NOT EXISTS (
    SELECT 1 FROM shop.product_variant v
     WHERE v.product_id = p.id AND v.is_active AND ${VARIANT_AVAILABLE_PREDICATE}
  ), p.is_best_seller DESC, cpp.position ASC NULLS LAST, ${IS_SPARE_PART}, pc.path ASC, own_cpp.position ASC NULLS LAST, p.created_at DESC`;

/**
 * Products in a category, including its descendants — browsing "Κουζίνα"
 * must show everything filed under its subcategories too. A recursive CTE
 * does this in one query; the Medusa version needed a separate round trip to
 * resolve child category ids first, and only ever handled one level.
 */
export async function getProductsByCategorySlug(
  slug: string,
  opts: { sort?: ProductSort; limit?: number; offset?: number; filters?: CategoryFilters; bestSellersFirst?: boolean } = {}
): Promise<{ products: Product[]; count: number }> {
  const { sort = "newest", limit = 24, offset = 0, filters, bestSellersFirst = false } = opts;
  const defaultOrder = bestSellersFirst ? SOLD_OUT_LAST_BEST_SELLERS_MANUAL_THEN_NEWEST : SOLD_OUT_LAST_MANUAL_THEN_NEWEST;

  const rows = (await sql`
    WITH RECURSIVE tree AS (
      -- path = each level's place among its siblings, in the same order as
      -- the subcategory tiles (sort_order, then Greek name). Sorting products
      -- by their category's path lists a parent page subcategory by
      -- subcategory, in the owner's order; the page's own products ('{}')
      -- come first. A leaf page has only '{}', so its order is unchanged.
      SELECT id, '{}'::int[] AS path FROM shop.category WHERE slug = ${slug} AND is_active
      UNION ALL
      -- Postgres allows a recursive CTE's self-reference (tree) to appear
      -- exactly once in the recursive term — two separate UNION ALL arms
      -- each joining tree fails ("must not appear more than once"), even
      -- parenthesized (confirmed live). So both edge types — the real
      -- parent_id chain, and shop.category_secondary_parent's cross-listing
      -- — are combined into one "edges" relation first, joined to tree once.
      -- A cross-listed category's products must show up in this subtree
      -- without changing its own primary parent_id; walking from tree (not
      -- just the root) also carries in a cross-listed category's own
      -- primary-parent descendants, in the same pass.
      SELECT c.id, t.path || edges.rank
        FROM tree t
        JOIN (
          SELECT e.id, e.parent,
                 ROW_NUMBER() OVER (PARTITION BY e.parent
                   ORDER BY ec.sort_order, ec.name COLLATE "el-GR-x-icu")::int AS rank
            FROM (
              SELECT id, parent_id AS parent FROM shop.category WHERE is_active
              UNION ALL
              SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
            ) e
            JOIN shop.category ec ON ec.id = e.id AND ec.is_active
        ) edges ON edges.parent = t.id
        JOIN shop.category c ON c.id = edges.id AND c.is_active
    ),
    -- One path per category: a category reachable twice (cross-listed)
    -- takes its earliest place.
    tree_path AS (
      SELECT id, MIN(path) AS path FROM tree GROUP BY id
    )
    SELECT ${productFields}, COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
      -- The product's place on this page: through its own category or one it
      -- is also listed in (shop.product_extra_category, 0057), whichever
      -- comes first. One row per product, so it never appears twice; NULL =
      -- not in this subtree at all.
      JOIN LATERAL (
        SELECT MIN(tp.path) AS path
          FROM tree_path tp
         WHERE tp.id = p.category_id
            OR tp.id IN (SELECT category_id FROM shop.product_extra_category WHERE product_id = p.id)
      ) pc ON pc.path IS NOT NULL
      -- The product's own subcategory order («Σειρά προϊόντων» there), so
      -- inside each subcategory group the parent page matches that page.
      LEFT JOIN shop.category_product_position own_cpp
        ON own_cpp.product_id = p.id AND own_cpp.category_id = p.category_id
      -- This page's own manual order (one row per placed product at most:
      -- the primary key is (category_id, product_id)), keyed by the page's
      -- category — not the product's — so each level keeps its own order.
      LEFT JOIN shop.category_product_position cpp
        ON cpp.product_id = p.id
       AND cpp.category_id = (SELECT id FROM shop.category WHERE slug = ${slug})
     WHERE p.is_active
     ${whereFilters(filters)}
     ${sort === "newest" ? defaultOrder : orderBy(sort)}
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as Array<ProductRow & { total_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    count: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}

/**
 * What filters are actually worth showing for one category (+ descendants)
 * right now — computed from real product/variant data, not a fixed list. See
 * CategoryFacets for the "only if it can actually narrow something" rule.
 */
// Cached like getActiveProductSlugs/getCachedSearchCatalog: a
// live recursive-category-walk + aggregate on every category-page view is
// unnecessary for filter bounds that only need to be a few seconds fresh.
// `slug` is part of the cache key automatically (unstable_cache keys on the
// wrapped function's own arguments in addition to the string below), so
// different categories never share a result. No cookies/auth/cart state is
// read here, so nothing request-specific ends up cached.
//
// Tagged with SEARCH_CACHE_TAG (not a new tag): every mutation that can
// change a facet's answer — product save/delete, variant save/delete —
// already calls updateTag(SEARCH_CACHE_TAG) for the search index, so this
// piggybacks on invalidation that already fires at the right times instead
// of wiring a second tag through the same call sites. The one gap is the
// inventory screen's stock edits (setStockAction/changeStockByAction in
// lib/admin/taxonomy-actions.ts), which invalidate the Meta feed tag but not
// this one directly; they do revalidate the whole storefront layout, which
// marks this entry stale for every page that reads it (soft path tags), and
// an order does the same for the listings that show what it sold
// (lib/actions/checkout.ts). It only feeds
// filter-UI bounds, never stock/checkout authorization, which is always
// re-checked live in lib/stock.ts and completeOrder.
export const getCategoryFilterFacets = unstable_cache(
  // null = the whole shop (/ola-ta-proionta): every main category's subtree.
  async (slug: string | null): Promise<CategoryFacets> => {
  const rows = (await sql`
    WITH RECURSIVE tree AS (
      SELECT id FROM shop.category
       WHERE ${slug === null ? sql`parent_id IS NULL` : sql`slug = ${slug}`} AND is_active
      UNION ALL
      -- Same combined-edges technique as getProductsByCategorySlug (see
      -- that function's comment) — facets must reflect the same product
      -- set the listing itself shows.
      SELECT c.id
        FROM tree t
        JOIN (
          SELECT id, parent_id AS parent FROM shop.category WHERE is_active
          UNION ALL
          SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
        ) edges ON edges.parent = t.id
        JOIN shop.category c ON c.id = edges.id AND c.is_active
    )
    SELECT
      MIN(v.price_cents) AS price_min_cents,
      MAX(v.price_cents) AS price_max_cents,
      bool_or(NOT ${VARIANT_AVAILABLE_PREDICATE}) AS has_out_of_stock,
      array_agg(DISTINCT p.material)
        FILTER (WHERE p.material IS NOT NULL AND p.material <> '') AS materials,
      array_agg(DISTINCT p.origin_country)
        FILTER (WHERE p.origin_country IS NOT NULL AND p.origin_country <> '') AS origins,
      (SELECT json_object_agg(mc.material, mc.n)
         FROM (SELECT p2.material, count(*)::int AS n
                 FROM shop.product p2
                WHERE p2.is_active AND (p2.category_id IN (SELECT id FROM tree)
                       OR p2.id IN (SELECT product_id FROM shop.product_extra_category
                                    WHERE category_id IN (SELECT id FROM tree)))
                  AND p2.material IS NOT NULL AND p2.material <> ''
                  AND EXISTS (SELECT 1 FROM shop.product_variant v2 WHERE v2.product_id = p2.id AND v2.is_active)
                GROUP BY p2.material) mc) AS material_counts
      FROM shop.product p
      JOIN shop.product_variant v ON v.product_id = p.id AND v.is_active
     WHERE p.is_active AND (p.category_id IN (SELECT id FROM tree)
                       OR p.id IN (SELECT product_id FROM shop.product_extra_category
                                    WHERE category_id IN (SELECT id FROM tree)))
  `) as unknown as Array<{
    price_min_cents: number | null;
    price_max_cents: number | null;
    has_out_of_stock: boolean | null;
    materials: string[] | null;
    origins: string[] | null;
    material_counts: Record<string, number> | null;
  }>;

  const row = rows[0];
  const materials = row?.materials ?? [];
  const originCodes = row?.origins ?? [];

  return {
    // Only a real range (min !== max) can narrow anything.
    priceMinCents: row && row.price_min_cents !== row.price_max_cents ? row.price_min_cents : null,
    priceMaxCents: row && row.price_min_cents !== row.price_max_cents ? row.price_max_cents : null,
    // Only meaningful if at least one in-scope product is actually out of
    // stock — otherwise the checkbox would filter nothing away.
    hasOutOfStock: row?.has_out_of_stock === true,
    materials: materials.length >= 2 ? materials.sort((a, b) => a.localeCompare(b, "el")) : [],
    materialCounts: row?.material_counts ?? {},
    origins:
      originCodes.length >= 2
        ? originCodes
            .map((code) => ({ code, label: COUNTRY_NAMES_EL[code.toLowerCase()] ?? code }))
            .sort((a, b) => a.label.localeCompare(b.label, "el"))
        : [],
  };
  },
  ["category-filter-facets"],
  { revalidate: STOREFRONT_DATA_REVALIDATE, tags: [SEARCH_CACHE_TAG] }
);

/**
 * How many products each of these categories (each with its own descendants)
 * has under the given filters — the counts beside «Κατηγορία» in a filtered
 * listing's filters. One query for all of them: the same subtree walk as
 * getProductsByCategorySlug, with every row tagged by the category it
 * started from, and the same whereFilters(), so a count always matches what
 * that subcategory's page shows with the same filters. A category with no
 * match is simply absent from the result.
 */
export async function getCategoryCountsWithFilters(
  slugs: string[],
  filters: CategoryFilters
): Promise<Record<string, number>> {
  if (slugs.length === 0) return {};
  const rows = (await sql`
    WITH RECURSIVE tree AS (
      SELECT id, slug AS root FROM shop.category WHERE slug = ANY(${slugs}) AND is_active
      UNION ALL
      SELECT c.id, t.root
        FROM tree t
        JOIN (
          SELECT id, parent_id AS parent FROM shop.category WHERE is_active
          UNION ALL
          SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
        ) edges ON edges.parent = t.id
        JOIN shop.category c ON c.id = edges.id AND c.is_active
    )
    SELECT t.root, COUNT(DISTINCT p.id)::int AS n
      FROM shop.product p
      JOIN tree t ON t.id = p.category_id
        OR t.id IN (SELECT category_id FROM shop.product_extra_category WHERE product_id = p.id)
     WHERE p.is_active
     ${whereFilters(filters)}
     GROUP BY t.root
  `) as unknown as Array<{ root: string; n: number }>;
  return Object.fromEntries(rows.map((r) => [r.root, r.n]));
}

export type Collection = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  // Bucket-relative storage path, like category.image_path. Read by the
  // homepage's Editorial Showcase as its fallback image.
  imagePath: string | null;
};

// Active-only, public fields — the admin's own AdminCollection (lib/admin/
// taxonomy.ts) additionally carries sortOrder/isActive/productCount, which
// have no storefront-facing meaning.
export async function getCollectionBySlug(slug: string): Promise<Collection | undefined> {
  const rows = await sql<Collection[]>`
    SELECT id, slug, title, description, image_path AS "imagePath"
      FROM shop.collection
     WHERE slug = ${slug} AND is_active
     LIMIT 1
  `;
  return rows[0];
}

// Flat membership via product_collection — no category-style recursive tree,
// collections don't nest.
export async function getProductsByCollectionSlug(
  slug: string,
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  const { sort = "newest", limit = 24, offset = 0 } = opts;

  const rows = (await sql`
    SELECT ${productFields}, COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
      JOIN shop.product_collection pc ON pc.product_id = p.id
      JOIN shop.collection col ON col.id = pc.collection_id
     WHERE p.is_active AND col.slug = ${slug} AND col.is_active
     ${orderBy(sort)}
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as Array<ProductRow & { total_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    count: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}

export async function getAllCollectionSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
  const rows = await sql<{ slug: string; updated_at: Date }[]>`
    SELECT slug, updated_at FROM shop.collection WHERE is_active ORDER BY slug`;
  return rows.map((r) => ({ slug: r.slug, updatedAt: new Date(r.updated_at).toISOString() }));
}

// Every active product's slug — the cheap "does /proionta/{slug} exist?"
// answer the product layout needs before its loading skeleton streams (see
// proionta/[handle]/layout.tsx). That layout also runs on every prefetch of
// a product link, so it must not cost a query per card on screen; one
// cached list does, at this catalogue size, for all of them. Same
// SEARCH_CACHE_TAG as the search index: every product create, edit,
// (de)activation and delete already calls updateTag on it. Not
// getCachedSearchCatalog itself — that one leaves out hide_from_search
// products, which still have a product page.
export const getActiveProductSlugs = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await sql<{ slug: string }[]>`SELECT slug FROM shop.product WHERE is_active`;
    return rows.map((r) => r.slug);
  },
  ["active-product-slugs"],
  { revalidate: STOREFRONT_DATA_REVALIDATE, tags: [SEARCH_CACHE_TAG] }
);

/**
 * The current slug of the active product that used to live at `oldSlug`
 * (shop.product_slug_redirect, migration 0040), or undefined. Only asked
 * once a request's slug turned out not to be a live product, so the normal
 * product page never pays for it.
 *
 * Any failure answers undefined, which means the 404 the URL got before old
 * slugs were remembered — never an error page in place of a not-found.
 */
export async function getRenamedProductSlug(oldSlug: string): Promise<string | undefined> {
  try {
    const rows = await sql<{ slug: string }[]>`
      SELECT p.slug
        FROM shop.product_slug_redirect r
        JOIN shop.product p ON p.id = r.product_id AND p.is_active
       WHERE r.old_slug = ${oldSlug}`;
    return rows[0]?.slug;
  } catch (error) {
    console.error("getRenamedProductSlug failed; answering 404.", error);
    return undefined;
  }
}

export type GalleryImage = { url: string; alt: string | null };

/**
 * Every photo of one product, in the order set in the dashboard (first =
 * main) — the product page's gallery. Listing queries keep reading only the
 * first photo (productFields' image_path), so a grid of cards doesn't carry
 * every card's whole gallery. `alt` is the photo's own alt text (written by
 * the dashboard's AI SEO tool), null where none was ever set.
 */
export async function getProductGallery(productId: string): Promise<GalleryImage[]> {
  const rows = await sql<{ storage_path: string; alt_text: string | null }[]>`
    SELECT storage_path, alt_text FROM shop.product_image
     WHERE product_id = ${productId}
     ORDER BY position`;
  return rows.flatMap((r) => {
    const url = publicImageUrl(r.storage_path);
    return url ? [{ url, alt: r.alt_text }] : [];
  });
}

export async function getProductBySlug(slug: string): Promise<Product | undefined> {
  const rows = (await sql`
    SELECT ${productFields}
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.slug = ${slug} AND p.is_active
     LIMIT 1
  `) as unknown as ProductRow[];
  if (!rows[0]) return undefined;
  return toDomainProduct(rows[0], await getNewArrivalWindowDays());
}

/**
 * One active product by its product code (a variant's SKU, e.g. "00047") —
 * for references the owner thinks of by code rather than URL, like the
 * "bought together" pairing (lib/bought-together.ts). By code, not slug, so
 * renaming the product (which changes its slug) doesn't silently break it.
 */
export async function getProductBySku(sku: string): Promise<Product | undefined> {
  const rows = (await sql`
    SELECT ${productFields}
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active
       AND EXISTS (SELECT 1 FROM shop.product_variant v WHERE v.product_id = p.id AND v.sku = ${sku})
     LIMIT 1
  `) as unknown as ProductRow[];
  if (!rows[0]) return undefined;
  return toDomainProduct(rows[0], await getNewArrivalWindowDays());
}

/**
 * New Arrivals: inside the rolling window OR flagged by the admin. Medusa
 * couldn't express this as a filter at all, so the old code fetched a
 * 200-product superset and filtered in JavaScript. Here it is a WHERE clause.
 */
export async function getNewArrivalsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  const { sort = "newest", limit = 24, offset = 0 } = opts;

  const rows = (await sql`
    SELECT ${productFields}, COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active
       AND ${NEW_ARRIVAL_PREDICATE}
     ${orderBy(sort)}
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as Array<ProductRow & { total_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    count: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}

// The Best sellers' default order («Προεπιλογή», ?sort=newest): sold-out
// last, as on category pages, then the owner's order from Admin → «Σειρά
// Best Sellers» (shop.product.best_seller_position), then any ticked product
// not yet placed A→Z — which is exactly the old order before any is placed.
const SOLD_OUT_LAST_BEST_SELLER_POSITION = sql`
  ORDER BY NOT EXISTS (
    SELECT 1 FROM shop.product_variant v
     WHERE v.product_id = p.id AND v.is_active AND ${VARIANT_AVAILABLE_PREDICATE}
  ), p.best_seller_position ASC NULLS LAST, p.title COLLATE "el-GR-x-icu"`;

/**
 * "Best sellers": the products the owner ticked in the product editor
 * (shop.product.is_best_seller). Feeds /best-sellers and the homepage's
 * "best_sellers" rail and showcase source, so all three always agree.
 * The default sort ("newest", shown as «Προεπιλογή») is the owner's order;
 * a title/price sort the shopper picks is honored exactly as chosen.
 */
export async function getBestSellerProductsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  const { sort = "newest", limit = 24, offset = 0 } = opts;

  const rows = (await sql`
    SELECT ${productFields}, COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active AND p.is_best_seller
     ${sort === "newest" ? SOLD_OUT_LAST_BEST_SELLER_POSITION : orderBy(sort)}
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as Array<ProductRow & { total_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    count: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}

/**
 * Every active product, for /ola-ta-proionta. Default order («Προεπιλογή»):
 * the ticked best sellers in the owner's order, then everything else newest
 * first, then sold-out products, and spare parts at the very end. p.id last, so products created at the same moment (an import) can't
 * swap places between two infinite-scroll batches.
 */
export async function getAllProductsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number; filters?: CategoryFilters } = {}
): Promise<{ products: Product[]; count: number }> {
  const { sort = "newest", limit = 24, offset = 0, filters } = opts;

  const rows = (await sql`
    SELECT ${productFields}, COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active
     ${whereFilters(filters)}
     ${sort === "newest"
       ? sql`ORDER BY ${IS_SPARE_PART}, NOT EXISTS (
           SELECT 1 FROM shop.product_variant v
            WHERE v.product_id = p.id AND v.is_active AND ${VARIANT_AVAILABLE_PREDICATE}
         ), p.is_best_seller DESC,
            CASE WHEN p.is_best_seller THEN p.best_seller_position END ASC NULLS LAST,
            CASE WHEN p.is_best_seller THEN p.title END COLLATE "el-GR-x-icu",
            p.created_at DESC, p.id`
       : orderBy(sort)}
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as Array<ProductRow & { total_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    count: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}

/**
 * A homepage showcase set to «Best sellers»: the ticked products from every
 * category first, then the rest of the shop newest first, so the section is
 * always full even with few (or no) products ticked. Sold-out products go
 * last, as in a category's default order. `bestSellerCount` is the real
 * number of ticked products — whether /best-sellers has anything to link to.
 */
export async function getBestSellersFilledProducts(
  limit: number
): Promise<{ products: Product[]; bestSellerCount: number }> {
  const rows = (await sql`
    SELECT ${productFields},
           COUNT(*) FILTER (WHERE p.is_best_seller) OVER () AS best_seller_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active
     ORDER BY NOT EXISTS (
       SELECT 1 FROM shop.product_variant v
        WHERE v.product_id = p.id AND v.is_active AND ${VARIANT_AVAILABLE_PREDICATE}
     ), p.is_best_seller DESC,
        -- Among the ticked ones the owner's order; the fill (unticked) has
        -- no position that counts, so it stays newest first.
        CASE WHEN p.is_best_seller THEN p.best_seller_position END ASC NULLS LAST,
        CASE WHEN p.is_best_seller THEN p.title END COLLATE "el-GR-x-icu",
        p.created_at DESC
     LIMIT ${limit}
  `) as unknown as Array<ProductRow & { best_seller_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    bestSellerCount: rows.length > 0 ? Number(rows[0].best_seller_count) : 0,
  };
}

export async function getProductsBySlugs(
  slugs: string[],
  opts: { bestSellersOnly?: boolean } = {}
): Promise<Product[]> {
  if (slugs.length === 0) return [];

  // bestSellersOnly: a showcase's picked best sellers — one the owner has
  // since unticked drops out, so the homepage never calls it a best seller.
  const rows = (await sql`
    SELECT ${productFields}
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active AND p.slug = ANY(${slugs})
       ${opts.bestSellersOnly ? sql`AND p.is_best_seller` : sql``}
  `) as unknown as ProductRow[];

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  // Callers (recently-viewed) rely on the requested order being preserved.
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  return slugs.flatMap((s) => {
    const r = bySlug.get(s);
    return r ? [toDomainProduct(r, newArrivalWindowDays)] : [];
  });
}

/**
 * Related products. Same-category is a real, honest signal; "customers also
 * bought" would be a fabricated one until order data exists (see CART_UX_SPEC
 * §12 and the identical reasoning already applied on the PDP).
 */
/**
 * Two-tier priority, one query: products in the exact same category first
 * (tier 0 — the most specific level this product sits at), then other
 * products anywhere under the same top-level/main category (tier 1 — walks
 * up to the root ancestor via `up`, then back down its whole subtree via
 * `tree`, same recursive-CTE shape getProductsByCategorySlug already uses).
 * A product already filed directly under a root category has `up`/`tree`
 * collapse to that same subtree, so the two tiers naturally overlap there
 * instead of needing a special case. `ORDER BY (c.slug <> handle)` sorts
 * tier 0 (false) before tier 1 (true) — Postgres orders booleans false-first.
 */
export async function getRelatedProducts(product: Product, limit = 8): Promise<Product[]> {
  if (!product.categoryHandle) return [];

  const rows = (await sql`
    WITH RECURSIVE up AS (
      SELECT id, parent_id FROM shop.category WHERE slug = ${product.categoryHandle}
      UNION ALL
      SELECT c.id, c.parent_id FROM shop.category c JOIN up ON c.id = up.parent_id
    ),
    root AS (
      SELECT id FROM up WHERE parent_id IS NULL LIMIT 1
    ),
    tree AS (
      SELECT id FROM root
      UNION ALL
      SELECT c.id FROM shop.category c JOIN tree t ON c.parent_id = t.id
    )
    SELECT ${productFields}
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active AND p.id <> ${product.id}
       AND (c.slug = ${product.categoryHandle} OR p.category_id IN (SELECT id FROM tree))
     ORDER BY (c.slug <> ${product.categoryHandle}), p.created_at DESC
     LIMIT ${limit}
  `) as unknown as ProductRow[];

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return rows.map((r) => toDomainProduct(r, newArrivalWindowDays));
}

/**
 * Cart cross-sell: other products from the categories already represented in
 * the cart, excluding what's in it. The Medusa version needed four sequential
 * HTTP round trips (fetch cart products → resolve each category id → fetch
 * candidates); this is one query.
 */
export async function getCartCrossSell(cartProductSlugs: string[], limit = 4): Promise<Product[]> {
  if (cartProductSlugs.length === 0) return [];

  const rows = (await sql`
    SELECT ${productFields}
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active
       AND NOT (p.slug = ANY(${cartProductSlugs}))
       AND p.category_id IN (
         SELECT category_id FROM shop.product
          WHERE slug = ANY(${cartProductSlugs}) AND category_id IS NOT NULL)
     ORDER BY p.created_at DESC
     LIMIT ${limit}
  `) as unknown as ProductRow[];

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return rows.map((r) => toDomainProduct(r, newArrivalWindowDays));
}

/**
 * The full catalog for the in-process Greek search (lib/search.ts).
 *
 * Kept in-process deliberately: Postgres has neither `unaccent` nor `pg_trgm`
 * installed here, and its ILIKE is not accent-insensitive — which is exactly
 * why lib/search.ts exists (Greek customers type "σεντονια" for "Σεντόνια").
 * The difference from the Medusa version is the feed: one indexed query
 * instead of a 1000-product HTTP fetch with every field expanded.
 */
// Was fetched fresh — full catalog, `json_agg`'d variants and all — on
// every debounced keystroke in the header search box (searchProducts() in
// lib/data/products.ts calls this directly, no cache in between). Now
// cached: `unstable_cache` requires a JSON-serializable return, so the Map/
// Set that callers actually want are built (cheaply, in memory) from a
// plain-array cache payload rather than cached directly — a Map/Set would
// silently come back empty through JSON serialization.
const getCachedSearchCatalog = unstable_cache(
  async (): Promise<{
    products: Product[];
    categoryNames: Array<[string, string[]]>;
    boostedIds: string[];
    // Ticked best sellers, in the owner's order.
    bestSellerIds: string[];
  }> => {
    // category_names: the product's own category, then every one above it, so
    // "κήπος" finds what is filed under «Γλαστροθήκες».
    const rows = (await sql`
      SELECT ${productFields}, p.is_search_boosted,
             (WITH RECURSIVE up AS (
                SELECT a.name, a.parent_id, 1 AS depth FROM shop.category a WHERE a.id = c.id
                UNION ALL
                SELECT b.name, b.parent_id, up.depth + 1 FROM shop.category b JOIN up ON b.id = up.parent_id
              ) SELECT json_agg(up.name ORDER BY up.depth) FROM up) AS category_names
        FROM shop.product p
        LEFT JOIN shop.category c ON c.id = p.category_id
       WHERE p.is_active AND NOT p.hide_from_search
    `) as unknown as Array<ProductRow & { is_search_boosted: boolean; category_names: string[] | null }>;

    const categoryNames: Array<[string, string[]]> = [];
    const boostedIds: string[] = [];
    for (const r of rows) {
      if (r.category_slug && r.category_names) categoryNames.push([r.category_slug, r.category_names]);
      if (r.is_search_boosted) boostedIds.push(r.id);
    }

    const bestSellers = await sql<{ id: string }[]>`
      SELECT p.id FROM shop.product p
       WHERE p.is_active AND p.is_best_seller AND NOT p.hide_from_search
       ORDER BY p.best_seller_position ASC NULLS LAST, p.title COLLATE "el-GR-x-icu"
    `;

    const newArrivalWindowDays = await getNewArrivalWindowDays();
    return {
      products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
      bestSellerIds: bestSellers.map((r) => r.id),
      categoryNames,
      boostedIds,
    };
  },
  ["search-catalog-v3"],
  { revalidate: STOREFRONT_DATA_REVALIDATE, tags: [SEARCH_CACHE_TAG, SEARCH_STOCK_CACHE_TAG] }
);

export async function getSearchCatalog(): Promise<{
  products: Product[];
  categoryNamesBySlug: Map<string, string[]>;
  boosted: Set<string>;
  bestSellerRank: Map<string, number>;
}> {
  const cached = await getCachedSearchCatalog();
  return {
    products: cached.products,
    categoryNamesBySlug: new Map(cached.categoryNames),
    boosted: new Set(cached.boostedIds),
    bestSellerRank: new Map(cached.bestSellerIds.map((id, i) => [id, i])),
  };
}

export const getSearchSynonymGroups = unstable_cache(
  async (): Promise<string[][]> => {
    const rows = await sql<{ terms: string }[]>`SELECT terms FROM shop.search_synonym`;
    return rows.map((r) =>
      r.terms.split(",").map((t) => t.trim()).filter(Boolean)
    ).filter((g) => g.length > 1);
  },
  ["search-synonyms-v2"],
  { revalidate: STOREFRONT_DATA_REVALIDATE, tags: [SEARCH_CACHE_TAG] }
);

/**
 * Every product page the sitemap may offer, with its <lastmod>.
 *
 * Active products only, minus any the owner set to noindex in the product
 * editor: the page then carries a noindex tag, and Search Console reports a
 * listed noindex URL as an error.
 *
 * lastmod is the later of the product's updated_at and its SEO row's
 * content_updated_at (moves only when a title/meta/robots field really
 * changed; migration 0035). updated_at moves on every product-form save,
 * the AI SEO tool, activating or hiding it, and, through migration 0039's
 * triggers, on a price, code or variant change and on any photo added,
 * removed, reordered or re-described. Not on a sale: checkout writes only
 * stock, and the page shows no stock count. So a stock change that flips
 * in stock / sold out doesn't move it either.
 */
export async function getAllProductSlugs(): Promise<{ handle: string; updatedAt: string }[]> {
  const rows = await sql<{ slug: string; updated_at: Date }[]>`
    SELECT p.slug,
           GREATEST(p.updated_at, seo.content_updated_at) AS updated_at
      FROM shop.product p
      LEFT JOIN shop.seo_meta seo ON seo.resource_type = 'product' AND seo.resource_id = p.id::text
     WHERE p.is_active
       AND seo.robots IS DISTINCT FROM 'noindex'
     ORDER BY p.slug`;
  return rows.map((r) => ({ handle: r.slug, updatedAt: new Date(r.updated_at).toISOString() }));
}

/**
 * Each active product's photos for the image sitemap, keyed by slug, in
 * gallery order (first = main) — the same URLs the product page shows
 * (getProductGallery). Joined against Storage's own object table, so a row
 * whose file was deleted or never finished uploading is left out instead of
 * offering Google a 404; that also leaves out pasted external URLs, which
 * can't be checked that way. The same URL twice on one product is listed
 * once.
 */
export async function getProductSitemapImages(): Promise<Map<string, string[]>> {
  const rows = await sql<{ slug: string; storage_path: string }[]>`
    SELECT p.slug, i.storage_path
      FROM shop.product_image i
      JOIN shop.product p ON p.id = i.product_id
      JOIN storage.objects o ON o.bucket_id = ${PRODUCT_IMAGE_BUCKET}
                            AND o.name = ltrim(i.storage_path, '/')
     WHERE p.is_active
     ORDER BY p.slug, i.position`;
  const bySlug = new Map<string, string[]>();
  for (const r of rows) {
    const url = publicImageUrl(r.storage_path);
    if (!url) continue;
    const urls = bySlug.get(r.slug) ?? [];
    if (!urls.includes(url)) urls.push(url);
    bySlug.set(r.slug, urls);
  }
  return bySlug;
}

/**
 * Products currently on sale: any active product with at least one variant
 * whose compare-at price is above its selling price.
 *
 * Filtered in SQL rather than by fetching everything and checking
 * compareAtPrice in JS — the sale page must paginate correctly, and a
 * post-filter would make `count` a lie and leave short pages.
 *
 * Nothing is stored to mark a product "on sale": the discount IS the price
 * relationship, so the page updates itself the moment a compare-at price is
 * set, cleared, or the product is deactivated. There is deliberately no
 * separate "sale" flag or collection to keep in sync.
 */
export async function getSaleProductsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  const { sort = "newest", limit = 24, offset = 0 } = opts;

  const rows = (await sql`
    SELECT ${productFields}, COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.is_active
       AND ${SALE_PREDICATE}
     ${orderBy(sort)}
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as Array<ProductRow & { total_count: string }>;

  const newArrivalWindowDays = await getNewArrivalWindowDays();
  return {
    products: rows.map((r) => toDomainProduct(r, newArrivalWindowDays)),
    count: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}
