import type { Metadata } from "next";
import { CategoryPLPView, PAGE_SIZE } from "@/components/category/CategoryPLPView";
import { getBestSellerProductsPaged, getNewArrivalsPaged, getSaleProductsPaged } from "@/lib/data/products";
import type { DynamicListingPath } from "@/lib/dynamic-listings";
import { canonicalListingPath, parsePage, parseSort } from "@/lib/search-params";
import { siteUrl } from "@/lib/site-config";

/**
 * /prosfores, /best-sellers and /nea-afiksi: listings whose products come
 * from a rule, not a category. Each has two routes that both render this:
 * the plain URL, cached for everyone, which passes no searchParams, and its
 * uncached copy under /filtra for a URL with a sort or page — the same split
 * as the category pages (lib/category-rewrites.ts says why).
 *
 * Sale: derived from the prices (a variant's compare-at above its selling
 * price), so there is no flag to keep in sync and the page can never
 * disagree with the prices customers see. Left indexable even when empty: a
 * permanent, linked destination whose emptiness is temporary.
 *
 * Best sellers: the default sort ("newest", labelled «Προεπιλογή») is the
 * owner's order from Admin → «Σειρά Best Sellers», not newest-first — see
 * getBestSellerProductsPaged.
 */
const LISTINGS = {
  "/prosfores": {
    title: "Προσφορές",
    description:
      "Όλα τα προϊόντα που βρίσκονται αυτή τη στιγμή σε προσφορά — δείτε τις τρέχουσες εκπτώσεις μας.",
    emptyMessage: "Δεν υπάρχουν προσφορές αυτή τη στιγμή — έλα σύντομα ξανά.",
    source: { type: "sale" },
    load: getSaleProductsPaged,
  },
  "/best-sellers": {
    title: "Best sellers",
    description: "Τα αγαπημένα προϊόντα για το σπίτι σας.",
    emptyMessage: "Δεν υπάρχουν best sellers αυτή τη στιγμή.",
    source: { type: "best-sellers" },
    load: getBestSellerProductsPaged,
  },
  "/nea-afiksi": {
    title: "Νέες αφίξεις",
    description: "Τα πιο πρόσφατα προϊόντα μας για το σπίτι — ανακάλυψε τις νέες αφίξεις πρώτος/η.",
    emptyMessage: "Δεν υπάρχουν νέες αφίξεις αυτή τη στιγμή — έλα σύντομα ξανά.",
    source: { type: "new-arrivals" },
    load: getNewArrivalsPaged,
  },
} as const satisfies Record<DynamicListingPath, unknown>;

export type ListingSearchParams = Promise<{ sort?: string; page?: string }>;

export async function dynamicListingMetadata(
  path: DynamicListingPath,
  searchParams?: ListingSearchParams
): Promise<Metadata> {
  const { title, description } = LISTINGS[path];
  const canonical = canonicalListingPath(path, parsePage((await searchParams)?.page));
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: `${siteUrl}${canonical}` },
  };
}

export async function DynamicListing({
  path,
  searchParams,
}: {
  path: DynamicListingPath;
  searchParams?: ListingSearchParams;
}) {
  const { title, description, emptyMessage, source, load } = LISTINGS[path];
  const sp = await searchParams;
  const sort = parseSort(sp?.sort);
  const page = parsePage(sp?.page);
  const { products, count } = await load({ sort, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });

  return (
    <CategoryPLPView
      title={title}
      description={description}
      breadcrumbs={[{ label: title, href: path }]}
      products={products}
      count={count}
      sort={sort}
      page={page}
      basePath={path}
      source={source}
      emptyMessage={emptyMessage}
    />
  );
}
