import { cache } from "react";
import {
  getActiveProductSlugs,
  getAllProductsPaged as dbGetAllProductsPaged,
  getAllCollectionSlugs,
  getAllProductSlugs,
  getCartCrossSell as dbGetCartCrossSell,
  getCategoryFilterFacets as dbGetCategoryFilterFacets,
  getCategoryCountsWithFilters,
  getBestSellerProductsPaged as dbGetBestSellerProductsPaged,
  getBestSellersFilledProducts as dbGetBestSellersFilledProducts,
  getNewArrivalsPaged as dbGetNewArrivalsPaged,
  getSaleProductsPaged as dbGetSaleProductsPaged,
  getProductBySlug,
  getProductBySku as dbGetProductBySku,
  getProductGallery,
  getProductSitemapImages as dbGetProductSitemapImages,
  getRenamedProductSlug,
  getProductsByCategorySlug,
  getProductsByCollectionSlug,
  getProductsBySlugs,
  getRelatedProducts as dbGetRelatedProducts,
  getSearchCatalog,
  getSearchSynonymGroups,
} from "@/lib/db/catalog";
import { expandQueryWithSynonyms } from "@/lib/data/search-management";
import { buildSearchIndexEntry, normalizeSearchText, rankSearchMatches, searchPriority } from "@/lib/search";
import type { Product } from "@/lib/types";
import type { CategoryFacets, CategoryFilters, GalleryImage, ProductSort } from "@/lib/db/catalog";

/**
 * Product reads. Every function here keeps the exact signature it had when
 * this file spoke to Medusa's Store API — the query engine underneath changed
 * completely, the contract with the component layer did not. That is what
 * made this swap a data-layer change rather than a storefront rewrite.
 *
 * `handle` is still the word used in this layer's vocabulary (it is what the
 * URL segment is called throughout the app); in the database the column is
 * `slug`. The translation happens here and nowhere else.
 */

export { getActiveProductSlugs, getProductGallery };
export type { CategoryFacets, CategoryFilters, GalleryImage, ProductSort };

export async function getProductsByCategoryHandle(
  categoryHandle: string,
  opts: { sort?: ProductSort; limit?: number; offset?: number; filters?: CategoryFilters; bestSellersFirst?: boolean } = {}
): Promise<{ products: Product[]; count: number }> {
  return getProductsByCategorySlug(categoryHandle, opts);
}

export async function getCategoryFilterFacets(categoryHandle: string): Promise<CategoryFacets> {
  return dbGetCategoryFilterFacets(categoryHandle);
}

/** Every active product, best sellers first — /ola-ta-proionta. */
export async function getAllProductsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number; filters?: CategoryFilters } = {}
): Promise<{ products: Product[]; count: number }> {
  return dbGetAllProductsPaged(opts);
}

/** The filters worth showing for the whole shop. */
export async function getAllProductsFacets(): Promise<CategoryFacets> {
  return dbGetCategoryFilterFacets(null);
}

/** Matching products per category handle under these filters (absent = 0). */
export async function getCategoryCountsByHandle(
  categoryHandles: string[],
  filters: CategoryFilters
): Promise<Record<string, number>> {
  return getCategoryCountsWithFilters(categoryHandles, filters);
}

export async function getProductsByCollectionHandle(
  collectionHandle: string,
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  return getProductsByCollectionSlug(collectionHandle, opts);
}

// PDP calls this once in generateMetadata and again in the page body for
// the same handle, in the same request — React.cache() dedupes that into
// one query instead of two (this is per-request memoization, not the
// cross-request kind unstable_cache does; the two compose fine, but this
// function doesn't need cross-request caching the way nav/search do since
// a product page isn't hit at nearly the same frequency).
export const getProductByHandle = cache(async (handle: string): Promise<Product | undefined> => {
  return getProductBySlug(handle);
});

export async function getProductByCode(code: string): Promise<Product | undefined> {
  return dbGetProductBySku(code);
}

/**
 * Whether /proionta/{handle} is a real product — for the product layout's
 * 404 check, which runs before the page's loading skeleton streams and on
 * every prefetch of a product link.
 *
 * The cached slug list answers "yes" for free. A "no" is confirmed against
 * the database before it's believed: the list can be up to 60 s stale if a
 * product was activated by anything that doesn't updateTag (a script, a
 * direct SQL edit), and a false 404 on a live product is far worse than one
 * extra query for a URL that's already about to 404. getProductByHandle is
 * request-cached, so on the rare path that reaches it the page reuses the
 * result.
 */
export async function productExists(handle: string): Promise<boolean> {
  if ((await getActiveProductSlugs()).includes(handle)) return true;
  return (await getProductByHandle(handle)) !== undefined;
}

/** Where a product's old URL now lives, if anywhere — see getRenamedProductSlug. */
export { getRenamedProductSlug };

export async function getNewArrivalsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  return dbGetNewArrivalsPaged(opts);
}

export async function getNewArrivals(limit = 4): Promise<Product[]> {
  const { products } = await dbGetNewArrivalsPaged({ limit });
  return products;
}

export async function getSaleProductsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  return dbGetSaleProductsPaged(opts);
}

export async function getBestSellerProductsPaged(
  opts: { sort?: ProductSort; limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  return dbGetBestSellerProductsPaged(opts);
}

export async function getBestSellersFilledProducts(
  limit: number
): Promise<{ products: Product[]; bestSellerCount: number }> {
  return dbGetBestSellersFilledProducts(limit);
}

export async function getBestSellerProducts(limit = 4): Promise<Product[]> {
  const { products } = await dbGetBestSellerProductsPaged({ limit });
  return products;
}

export async function getProductsByHandles(
  handles: string[],
  opts: { bestSellersOnly?: boolean } = {}
): Promise<Product[]> {
  return getProductsBySlugs(handles, opts);
}

export async function getRelatedProducts(product: Product, limit = 8): Promise<Product[]> {
  return dbGetRelatedProducts(product, limit);
}

export async function getCartCrossSell(cartProductHandles: string[], limit = 4): Promise<Product[]> {
  return dbGetCartCrossSell(cartProductHandles, limit);
}

/**
 * Greek-aware search. The ranking engine (lib/search.ts) is unchanged — it
 * never depended on Medusa, and it is still the right answer here: this
 * database has neither `unaccent` nor `pg_trgm`, and Postgres ILIKE is not
 * accent-insensitive, which is precisely the gap lib/search.ts closes.
 *
 * What did change is the feed: one indexed SQL query instead of fetching a
 * 1000-product superset over HTTP with every field expanded, on every search.
 */
export async function searchProducts(
  query: string,
  opts: { limit?: number; offset?: number } = {}
): Promise<{ products: Product[]; count: number }> {
  const trimmed = query.trim();
  if (!trimmed) return { products: [], count: 0 };

  const { limit = 24, offset = 0 } = opts;
  const [{ products, categoryNamesBySlug, boosted, bestSellerRank }, synonymGroups] = await Promise.all([
    getSearchCatalog(),
    getSearchSynonymGroups(),
  ]);
  const queries = expandQueryWithSynonyms(trimmed, synonymGroups);

  const ranked = rankSearchMatches(
    queries,
    products.map((product) => {
      // Real Greek display names ("Τηγάνια"), not the Latin URL slug — the
      // slug would never match a Greek-language query.
      const entry = buildSearchIndexEntry({
        title: product.title,
        skus: product.variants.map((v) => v.code),
        categoryNames: categoryNamesBySlug.get(product.categoryHandle) ?? [],
        brand: product.brand,
      });
      return {
        entry,
        item: product,
        tieBreak: entry.normalizedTitle,
        isBoosted: boosted.has(product.id),
        priority: searchPriority(product, bestSellerRank.get(product.id)),
      };
    })
  );

  return { products: ranked.slice(offset, offset + limit), count: ranked.length };
}

/**
 * What the search offers before anything is typed and when nothing matched:
 * the owner's best sellers that can be bought now, one per kind (the title's
 * first word) so four pot stands don't fill the list. Read from the same cached
 * catalogue as the search itself, so it costs no query of its own.
 */
export async function getSearchSuggestions(limit = 4): Promise<Product[]> {
  const { products, bestSellerRank } = await getSearchCatalog();
  const priority = (p: Product) => searchPriority(p, bestSellerRank.get(p.id));
  const seenKinds = new Set<string>();
  const kind = (p: Product) => normalizeSearchText(p.title).split(" ")[0];
  return products
    .filter((p) => p.isAvailable && bestSellerRank.has(p.id))
    .sort((a, b) => priority(a) - priority(b))
    .filter((p) => !seenKinds.has(kind(p)) && seenKinds.add(kind(p)))
    .slice(0, limit);
}

export async function getAllProductHandles(): Promise<{ handle: string; updatedAt: string }[]> {
  return getAllProductSlugs();
}

export async function getProductSitemapImages(): Promise<Map<string, string[]>> {
  return dbGetProductSitemapImages();
}

export async function getAllCollectionHandles(): Promise<{ handle: string; updatedAt: string }[]> {
  const collections = await getAllCollectionSlugs();
  return collections.map((c) => ({ handle: c.slug, updatedAt: c.updatedAt }));
}
