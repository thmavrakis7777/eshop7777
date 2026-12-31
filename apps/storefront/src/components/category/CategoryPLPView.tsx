import type { ReactNode } from "react";
import Link from "@/components/ui/Link";
import { Breadcrumbs, type Crumb } from "@/components/category/Breadcrumbs";
import { CategoryChildNav, type ChildCategoryLink } from "@/components/category/CategoryChildNav";
import { CategorySeeAlso } from "@/components/category/CategorySeeAlso";
import { SortControl } from "@/components/category/SortControl";
import { CategoryFilterSidebar } from "@/components/category/CategoryFilterSidebar";
import { CategoryFilterDrawer } from "@/components/category/CategoryFilterDrawer";
import { renderBody } from "@/components/content/ContentPageView";
import { InfiniteProductGrid, type ProductSource } from "@/components/category/InfiniteProductGrid";
import { CategoryFaq } from "@/components/category/CategoryFaq";
import { ActiveFilterChips } from "@/components/category/ActiveFilterChips";
import type { ActiveFilterChip } from "@/lib/active-filters";
import type { CategoryFilterOptions } from "@/lib/category-filter";
import { PRODUCTS_ANCHOR_ID } from "@/lib/scroll-to-products";
import { ScrollToProducts } from "@/components/category/ScrollToProducts";
import { RememberShoppingPage } from "@/components/layout/RememberShoppingPage";
import type { FaqItem, Product } from "@/lib/types";
import type { CategoryFacets, CategoryFilters, ProductSort } from "@/lib/data/products";
import { descriptionPlainText } from "@/lib/category-visibility";
import { safeJsonLd } from "@/lib/json-ld";
import { siteUrl } from "@/lib/site-config";

// Bumped from 12 to 24 alongside infinite scroll: fewer round-trips per
// scroll session, still small/fast for the first paint. One shared value
// for the SSR'd first page and every client-fetched batch after it, so a
// direct visit to ?page=2 always renders the exact same slice either way.
const PAGE_SIZE = 24;

export { PAGE_SIZE };

export async function CategoryPLPView({
  title,
  description,
  breadcrumbs,
  childCategories,
  childNavTitle,
  childNavVariant,
  activeFilters,
  categoryFilter,
  relatedCategories,
  parentLink,
  longDescription,
  faq,
  products,
  count,
  sort,
  page,
  basePath,
  source,
  extraParams,
  emptyMessage,
  emptyExtra,
  sortable = true,
  facets,
  filters,
  collectionUrl,
}: {
  title: string;
  description?: string;
  breadcrumbs: Crumb[];
  /** Direct children of the category being viewed — never the whole subtree. */
  childCategories?: ChildCategoryLink[];
  childNavTitle?: string;
  /** "chips" on a filtered category listing — see CategoryChildNav. */
  childNavVariant?: "cards" | "chips";
  /** «Κατηγορία» tick boxes in the filters (lib/category-filter.ts). */
  categoryFilter?: CategoryFilterOptions;
  /** The active filters as removable chips, above the products (lib/active-filters.ts). */
  activeFilters?: { chips: ActiveFilterChip[]; clearHref: string | null };
  /**
   * «Δείτε επίσης» — the other subcategories of the same parent, shown after
   * the products. CategoryRoute only passes it for a leaf category; a page
   * with its own subcategories already lists those above the grid.
   */
  relatedCategories?: Pick<ChildCategoryLink, "name" | "href">[];
  /**
   * Where "up one level" goes. Offered again beside the empty state because
   * a shopper who lands on a category with nothing in it is looking at the
   * middle of the page, not at the breadcrumb they scrolled past.
   */
  parentLink?: Crumb;
  /**
   * Owner-written category copy, rendered *after* the grid rather than
   * between the H1 and the products. It runs to several paragraphs where
   * it exists at all, and putting that above the fold would push the child
   * picker and the products themselves off a phone screen — the shopper
   * came to shop, and the crawler reads the page either way.
   */
  longDescription?: string;
  /**
   * The category's «Συχνές Ερωτήσεις», shown after the products and «Δείτε
   * επίσης». CategoryRoute passes it only on the cached page-1 copy, never on
   * ?page=N or a filtered /filtra URL, so the same answers don't repeat
   * across many URLs (CATEGORY_FAQ_SPEC.md).
   */
  faq?: FaqItem[] | null;
  products: Product[];
  count: number;
  sort: ProductSort;
  page: number;
  // Pure path, no query string — e.g. "/kouzina", not "/kouzina?sort=...".
  basePath: string;
  // Which data adapter the infinite-scroll grid should call for subsequent
  // batches (category/subcategory, New Arrivals, or search) — see
  // lib/actions/products.ts.
  source: ProductSource;
  // Fixed params every page link must keep (e.g. the search query `q`) —
  // separate from `basePath` so pagination/sort links don't end up with a
  // malformed second "?" when basePath itself would otherwise carry a query.
  extraParams?: Record<string, string>;
  emptyMessage?: string;
  /** Shown under the empty message: what to do or see instead (search). */
  emptyExtra?: ReactNode;
  // Search results are relevance-ranked by lib/search.ts, and
  // searchProducts() takes no sort at all — rendering the sort control
  // there produced a dropdown that rewrote the URL, changed nothing, and
  // visibly snapped back to "Νεότερα πρώτα" (confirmed live). Listings
  // that really are sortable leave this at its default.
  sortable?: boolean;
  // Category-only: which filters can be shown and which are currently
  // active. Undefined for listing types that don't offer filtering yet
  // (search, sale, featured, collections) — nothing filter-related renders.
  facets?: CategoryFacets;
  filters?: CategoryFilters;
  /**
   * Absolute URL of this listing, e.g. `${siteUrl}/kouzina/mageirika-skeyi`.
   * Only passed for real category/subcategory pages (CategoryRoute) — search
   * results, New Arrivals, Sale and Collections leave this undefined, so no
   * CollectionPage schema is emitted for listing types that aren't a
   * genuine, permanent taxonomy node. Renders `mainEntity.itemListElement`
   * from whatever `products` this page actually shows (real handles/titles,
   * correctly offset for pagination) — never invented, never a fake
   * Product schema.
   */
  collectionUrl?: string;
}) {
  // The visible text that describes this listing: the short subtitle where a
  // listing type has one, otherwise the category copy shown under the grid
  // (category pages have only that). Structured data must describe what is
  // on the page, so it is that text, never the meta description.
  const schemaDescription = descriptionPlainText(description) ?? descriptionPlainText(longDescription);
  const collectionJsonLd = collectionUrl
    ? {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: title,
        url: collectionUrl,
        ...(schemaDescription ? { description: schemaDescription } : {}),
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: count,
          itemListElement: products.map((p, i) => ({
            "@type": "ListItem",
            position: (page - 1) * PAGE_SIZE + i + 1,
            url: `${siteUrl}/proionta/${p.handle}`,
            name: p.title,
          })),
        },
      }
    : null;

  return (
    <>
      {collectionJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }} />
      )}
      <Breadcrumbs items={breadcrumbs} />

      <div className="container-shell mt-4">
        <h1 className="text-3xl text-ink md:text-4xl">{title}</h1>
        {description && <p className="mt-3 max-w-2xl text-sm text-ink-muted md:text-base">{description}</p>}

        {childCategories && childCategories.length > 0 && (
          <CategoryChildNav title={childNavTitle ?? "Διαλέξτε κατηγορία"} items={childCategories} variant={childNavVariant} />
        )}

        {/* Where a filter change lands (lib/scroll-to-products.ts): the active
            filters and the results bar, just under the sticky header. */}
        <div id={PRODUCTS_ANCHOR_ID} className="scroll-mt-20 lg:scroll-mt-36" aria-hidden="true" />
        <ScrollToProducts signature={`${basePath}?${JSON.stringify(filters ?? {})}:${sort}`} />
        {/* Where «Συνέχεια αγορών» returns to (lib/last-shopping-page.ts). */}
        <RememberShoppingPage
          signature={`${basePath}?${JSON.stringify(extraParams ?? {})}${JSON.stringify(filters ?? {})}:${sort}:${page}`}
        />

        {activeFilters && <ActiveFilterChips chips={activeFilters.chips} clearHref={activeFilters.clearHref} />}

        <div className={`${activeFilters?.chips.length ? "mt-4" : "mt-8"} flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4`}>
          <span className="text-sm text-ink-muted">{count} προϊόντα</span>
          <div className="flex items-center gap-3">
            {facets && filters && <CategoryFilterDrawer facets={facets} filters={filters} categoryFilter={categoryFilter} />}
            {sortable && (
              // Category pages and /best-sellers default to the owner's manual
              // order, so "Νεότερα πρώτα" would mislabel it there.
              <SortControl
                current={sort}
                defaultLabel={
                  ["category", "best-sellers", "all"].includes(source.type) ? "Προεπιλογή" : undefined
                }
                hasCachedPage={["category", "sale", "best-sellers", "new-arrivals", "all"].includes(source.type)}
              />
            )}
          </div>
        </div>

        <div className="mt-6 flex items-start gap-8">
          {facets && filters && <CategoryFilterSidebar facets={facets} filters={filters} categoryFilter={categoryFilter} />}

          <div className="min-w-0 flex-1">
            {products.length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-sm text-ink-muted">
                  {emptyMessage ?? "Δεν βρέθηκαν προϊόντα σε αυτή την κατηγορία αυτή τη στιγμή."}
                </p>
                {parentLink && (
                  <Link
                    href={parentLink.href}
                    className="mt-4 inline-block py-1.5 text-sm font-medium text-accent hover:underline"
                  >
                    <span aria-hidden="true">←</span> Επιστροφή σε {parentLink.label}
                  </Link>
                )}
                {emptyExtra}
              </div>
            ) : (
              <InfiniteProductGrid
                source={source}
                sort={sort}
                page={page}
                pageSize={PAGE_SIZE}
                initialProducts={products}
                initialCount={count}
                basePath={basePath}
                extraParams={extraParams}
                filters={filters}
              />
            )}
          </div>
        </div>

        {relatedCategories && <CategorySeeAlso items={relatedCategories} />}

        <CategoryFaq faq={faq} className="mt-14 max-w-3xl" />

        {longDescription && (
          <section className="mt-14 max-w-3xl border-t border-border pt-8">
            <div className="flex flex-col gap-4 text-sm leading-relaxed md:text-base">
              {renderBody(longDescription)}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
