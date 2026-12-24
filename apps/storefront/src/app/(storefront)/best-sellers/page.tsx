import { DynamicListing, dynamicListingMetadata } from "@/components/category/DynamicListing";

// Cached for everyone: reads no query string (components/category/DynamicListing.tsx).
export const revalidate = 86400;

export const generateMetadata = () => dynamicListingMetadata("/best-sellers");

export default function BestSellersPage() {
  return <DynamicListing path="/best-sellers" />;
}
