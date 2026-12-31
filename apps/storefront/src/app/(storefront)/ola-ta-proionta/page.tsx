import { AllProductsListing, allProductsMetadata } from "@/components/category/AllProductsListing";

// Cached for everyone: reads no query string (components/category/AllProductsListing.tsx).
export const revalidate = 86400;

export const generateMetadata = () => allProductsMetadata();

export default function AllProductsPage() {
  return <AllProductsListing />;
}
