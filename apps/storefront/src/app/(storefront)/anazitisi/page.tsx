import type { Metadata } from "next";
import { CategoryPLPView, PAGE_SIZE } from "@/components/category/CategoryPLPView";
import { SearchCallUs } from "@/components/layout/SearchSuggestions";
import { ProductCard } from "@/components/product/ProductCard";
import { getSearchSuggestions, searchProducts } from "@/lib/data/products";
import { getSiteSettings } from "@/lib/data/site-settings";
import { parsePage, parseSearchQuery } from "@/lib/search-params";

type Props = { searchParams: Promise<{ q?: string | string[]; page?: string }> };

// noindex: an internal search-results page is near-infinite, thin, duplicate
// content — and without an explicit canonical it inherits the root layout's
// `canonical: "/"`, which would point every query's results at the homepage.
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = parseSearchQuery((await searchParams).q);
  return {
    title: q ? `Αναζήτηση: ${q}` : "Αναζήτηση",
    robots: { index: false, follow: true },
    alternates: { canonical: "/anazitisi" },
  };
}

export default async function SearchPage({ searchParams }: Props) {
  const { q: rawQuery, page: pageParam } = await searchParams;
  const query = parseSearchQuery(rawQuery);
  const page = parsePage(pageParam);

  const { products, count } = query
    ? await searchProducts(query, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })
    : { products: [], count: 0 };
  const [suggestions, settings] =
    products.length === 0 ? await Promise.all([getSearchSuggestions(), getSiteSettings()]) : [[], null];

  return (
    <CategoryPLPView
      title={query ? `Αποτελέσματα για «${query}»` : "Αναζήτηση"}
      description={
        query
          ? undefined
          : "Αναζητήστε προϊόντα με βάση το όνομα ή τον κωδικό προϊόντος."
      }
      breadcrumbs={[{ label: "Αναζήτηση", href: "/anazitisi" }]}
      products={products}
      count={count}
      sort="newest"
      sortable={false}
      page={page}
      basePath="/anazitisi"
      source={{ type: "search", query }}
      extraParams={{ q: query }}
      emptyMessage={
        query
          ? `Δεν βρέθηκαν προϊόντα για «${query}». Δοκιμάστε διαφορετική λέξη ή τον κωδικό προϊόντος.`
          : "Πληκτρολογήστε κάτι για να ξεκινήσει η αναζήτηση."
      }
      emptyExtra={
        <>
          <div className="mt-3">
            <SearchCallUs phone={settings?.contactPhone?.trim() || null} />
          </div>
          {suggestions.length > 0 && (
            <section className="mt-10 text-left">
              <h2 className="text-xl text-ink">Best Sellers</h2>
              <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
                {suggestions.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </section>
          )}
        </>
      }
    />
  );
}
