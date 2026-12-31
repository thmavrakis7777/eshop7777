/**
 * The listings built from a rule instead of a category. Dependency-free:
 * next.config.ts imports it (through lib/category-rewrites.ts).
 */
export const DYNAMIC_LISTING_PATHS = ["/prosfores", "/best-sellers", "/nea-afiksi"] as const;
/** Every product. Apart from the three above because it takes filters too (components/category/AllProductsListing.tsx). */
export const ALL_PRODUCTS_PATH = "/ola-ta-proionta";
export type DynamicListingPath = (typeof DYNAMIC_LISTING_PATHS)[number];
