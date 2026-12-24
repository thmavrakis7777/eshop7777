import { DynamicListing, dynamicListingMetadata } from "@/components/category/DynamicListing";

// Cached for everyone: reads no query string (components/category/DynamicListing.tsx).
export const revalidate = 86400;

export const generateMetadata = () => dynamicListingMetadata("/prosfores");

export default function SalePage() {
  return <DynamicListing path="/prosfores" />;
}
