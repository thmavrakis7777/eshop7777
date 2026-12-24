import {
  DynamicListing,
  dynamicListingMetadata,
  type ListingSearchParams,
} from "@/components/category/DynamicListing";

// Uncached sorted/paged copy of /prosfores (components/category/DynamicListing.tsx).
type Props = { searchParams: ListingSearchParams };

export const generateMetadata = ({ searchParams }: Props) => dynamicListingMetadata("/prosfores", searchParams);

export default function FilteredSalePage({ searchParams }: Props) {
  return <DynamicListing path="/prosfores" searchParams={searchParams} />;
}
