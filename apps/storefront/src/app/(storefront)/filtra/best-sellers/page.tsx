import {
  DynamicListing,
  dynamicListingMetadata,
  type ListingSearchParams,
} from "@/components/category/DynamicListing";

// Uncached sorted/paged copy of /best-sellers (components/category/DynamicListing.tsx).
type Props = { searchParams: ListingSearchParams };

export const generateMetadata = ({ searchParams }: Props) => dynamicListingMetadata("/best-sellers", searchParams);

export default function FilteredBestSellersPage({ searchParams }: Props) {
  return <DynamicListing path="/best-sellers" searchParams={searchParams} />;
}
