import {
  DynamicListing,
  dynamicListingMetadata,
  type ListingSearchParams,
} from "@/components/category/DynamicListing";

// Uncached sorted/paged copy of /nea-afiksi (components/category/DynamicListing.tsx).
type Props = { searchParams: ListingSearchParams };

export const generateMetadata = ({ searchParams }: Props) => dynamicListingMetadata("/nea-afiksi", searchParams);

export default function FilteredNewArrivalsPage({ searchParams }: Props) {
  return <DynamicListing path="/nea-afiksi" searchParams={searchParams} />;
}
