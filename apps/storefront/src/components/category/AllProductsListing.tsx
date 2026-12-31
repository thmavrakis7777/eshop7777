import type { Metadata } from "next";
import { toChildLinks } from "@/components/category/CategoryChildNav";
import { CategoryPLPView, PAGE_SIZE } from "@/components/category/CategoryPLPView";
import { activeFilterChips, listingHref } from "@/lib/active-filters";
import { getNavCategories } from "@/lib/data/categories";
import { getAllProductsFacets, getAllProductsPaged, getCategoryCountsByHandle } from "@/lib/data/products";
import { ALL_PRODUCTS_PATH } from "@/lib/dynamic-listings";
import { canonicalListingPath, countActiveFilters, hasAnyFilterParam, parseFilters, parsePage, parseSort } from "@/lib/search-params";
import { siteUrl } from "@/lib/site-config";

/**
 * /ola-ta-proionta: the whole shop in one listing, where the homepage hero's
 * «Ανακαλύψτε τη συλλογή» leads (owner, 2026-12-31). Laid out like a main
 * category whose subcategories are the shop's main categories, so a shopper
 * can narrow down at once instead of scrolling a mixed list. Best sellers
 * come first (getAllProductsPaged).
 *
 * Two routes render it, the same split as every listing
 * (lib/category-rewrites.ts): the plain URL, cached for everyone, passes no
 * searchParams; its uncached copy under /filtra takes a sort, page or filter.
 */
const TITLE = "Όλα τα Προϊόντα";
const DESCRIPTION =
  "Όλα τα προϊόντα του MAVRAKIS HOME σε μία σελίδα: είδη κουζίνας, σπιτιού, κήπου, μπάνιου, υγραερίου και εργαλεία.";

export type AllProductsSearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function allProductsMetadata(searchParams?: AllProductsSearchParams): Promise<Metadata> {
  const sp = (await searchParams) ?? {};
  const canonical = canonicalListingPath(ALL_PRODUCTS_PATH, parsePage(sp.page));
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical },
    // Filter combinations stay out of the index, as on category pages.
    ...(hasAnyFilterParam(sp) ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title: TITLE, description: DESCRIPTION, url: `${siteUrl}${canonical}` },
  };
}

export async function AllProductsListing({ searchParams }: { searchParams?: AllProductsSearchParams }) {
  const sp = (await searchParams) ?? {};
  const sort = parseSort(sp.sort);
  const page = parsePage(sp.page);
  const [roots, facets] = await Promise.all([getNavCategories(), getAllProductsFacets()]);
  // Service ('landing') categories have no products to filter.
  const productRoots = roots.filter((c) => c.pageType !== "landing");
  const filters = parseFilters(
    sp,
    facets,
    productRoots.map((c) => c.handle)
  );
  const { categories: selected = [], ...otherFilters } = filters;
  const isFiltered = countActiveFilters(filters) > 0;

  const [{ products, count }, filteredCounts] = await Promise.all([
    getAllProductsPaged({ sort, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, filters }),
    countActiveFilters(otherFilters) > 0
      ? getCategoryCountsByHandle(productRoots.map((c) => c.handle), otherFilters)
      : null,
  ]);

  const options = productRoots
    .map((c) => ({
      slug: c.handle,
      name: c.name,
      href: listingHref(c.canonicalHref, sort, otherFilters),
      count: filteredCounts ? (filteredCounts[c.handle] ?? 0) : c.productCount,
    }))
    .filter((o) => o.count > 0 || selected.includes(o.slug));

  return (
    <CategoryPLPView
      title={TITLE}
      breadcrumbs={[{ label: TITLE, href: ALL_PRODUCTS_PATH }]}
      childCategories={
        isFiltered
          ? options.map((o) => ({ name: o.name, href: o.href, productCount: o.count }))
          : toChildLinks(roots)
      }
      childNavTitle="Αγοράστε ανά κατηγορία"
      childNavVariant={isFiltered ? "chips" : "cards"}
      categoryFilter={
        options.length > 0
          ? { mode: "children", options: options.map(({ slug, name, count }) => ({ slug, name, count })), selected }
          : undefined
      }
      activeFilters={
        isFiltered
          ? activeFilterChips(
              filters,
              facets,
              ALL_PRODUCTS_PATH,
              sort,
              Object.fromEntries(productRoots.map((c) => [c.handle, c.name]))
            )
          : undefined
      }
      products={products}
      count={count}
      sort={sort}
      page={page}
      basePath={ALL_PRODUCTS_PATH}
      source={{ type: "all" }}
      facets={facets}
      filters={filters}
      emptyMessage="Δεν βρέθηκαν προϊόντα με αυτά τα φίλτρα."
    />
  );
}
