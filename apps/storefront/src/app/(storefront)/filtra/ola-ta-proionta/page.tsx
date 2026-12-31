import {
  AllProductsListing,
  allProductsMetadata,
  type AllProductsSearchParams,
} from "@/components/category/AllProductsListing";

// Uncached sorted/paged/filtered copy of /ola-ta-proionta (components/category/AllProductsListing.tsx).
type Props = { searchParams: AllProductsSearchParams };

export const generateMetadata = ({ searchParams }: Props) => allProductsMetadata(searchParams);

export default function FilteredAllProductsPage({ searchParams }: Props) {
  return <AllProductsListing searchParams={searchParams} />;
}
