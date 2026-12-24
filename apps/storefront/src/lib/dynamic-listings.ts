/**
 * The listings built from a rule instead of a category. Dependency-free:
 * next.config.ts imports it (through lib/category-rewrites.ts).
 */
export const DYNAMIC_LISTING_PATHS = ["/prosfores", "/best-sellers", "/nea-afiksi"] as const;
export type DynamicListingPath = (typeof DYNAMIC_LISTING_PATHS)[number];
