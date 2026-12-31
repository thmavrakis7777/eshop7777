/**
 * Content/CMS domain types and pure helpers.
 *
 * Deliberately dependency-free and CLIENT-SAFE: no database import, no
 * `server-only`. Client Components (ConsentBanner, AnalyticsScripts,
 * HeroCarousel, PromoBannerBar) need these shapes and one pure predicate, and
 * must be able to import them without dragging the Postgres driver into the
 * browser bundle.
 *
 * That is not hypothetical — it happened. When these types briefly lived
 * alongside the queries in lib/db/content.ts, ConsentBanner's *value* import
 * of hasAnyAnalyticsService pulled `postgres` (and its net/tls/fs imports)
 * into the client graph. `server-only` turned what would have been a
 * confusing bundling failure into an immediate, explicit build error.
 *
 * Rule this file encodes: types and pure functions here, queries in
 * lib/db/content.ts, and the two never merge.
 */

export type SiteSettings = {
  // Branding. `storeName` is the one every visible brand mention reads —
  // header/footer/mobile-menu logos, <title> template, JSON-LD, emails —
  // so changing it in the admin renames the whole storefront. Falls back to
  // lib/site-config.ts's build-time constant only when unset/unreadable.
  storeName: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
  ogImageUrl: string | null;
  defaultSeoTitle: string | null;
  defaultSeoDescription: string | null;
  footerTagline: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  contactAddress: string | null;
  businessHours: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  tiktokUrl: string | null;
  announcementText: string | null;
  cartMessage: string | null;
  // Global defaults for the PDP's delivery/returns/payment line — see
  // ProductExtra.deliveryTextOverride/etc for the per-product override.
  pdpDeliveryText: string | null;
  pdpReturnsText: string | null;
  pdpPaymentText: string | null;
  // Header "Phone Orders" line. The number itself is contactPhone — one
  // number for the whole site, shown in two places.
  phoneOrdersEnabled: boolean;
  phoneOrdersLabel: string | null;
  // Email settings — read by lib/email/send.ts. All optional; every consumer
  // falls back sensibly (owner notification -> contactEmail, newsletter
  // sender -> RESEND_FROM_EMAIL, copy -> hardcoded Greek defaults) so an
  // empty settings row degrades to exactly what shipped before these existed.
  ownerNotificationEmail: string | null;
  newsletterNotificationEmail: string | null;
  newsletterFromEmail: string | null;
  newsletterSubject: string | null;
  newsletterHeading: string | null;
  newsletterBody: string | null;
  newsletterButtonText: string | null;
  newsletterButtonUrl: string | null;
  newsletterFooter: string | null;
  // Global stock-quantity-limit + direct-inquiry feature. Both nullable —
  // an unset message falls back to a hardcoded default (see
  // lib/whatsapp.ts's resolveStockInquiryMessage); an unset WhatsApp number
  // simply hides the WhatsApp action wherever the notice renders. Separate
  // from contactPhone on purpose — WhatsApp needs full international format,
  // contactPhone stays local display format for tel: links.
  stockInquiryMessage: string | null;
  whatsappPhone: string | null;
  // ΑΦΜ — read by the storefront only for the Store JSON-LD's vatID (see
  // buildLocalBusinessJsonLd). Edited in Content → Header & Footer (ΑΦΜ).
  vatNumber: string | null;
};

export type PromoBanner = {
  headline: string | null;
  body: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  endsAt: string | null;
};

export type AnalyticsSettings = {
  ga4MeasurementId: string | null;
  gtmContainerId: string | null;
  metaPixelId: string | null;
  clarityProjectId: string | null;
};

export type HomepageBlock = {
  id: string;
  eyebrow: string | null;
  heading: string | null;
  body: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  imageUrl: string | null;
  // Falls back to imageUrl when empty — see DeviceImage.tsx, the one place
  // that interprets this fallback for rendering.
  tabletImageUrl: string | null;
  mobileImageUrl: string | null;
  imageAlt: string | null;
};

/**
 * The homepage's section types. Adding one costs a member here, a case in
 * the storefront renderer and a case in the admin form — deliberately not a
 * migration, which is why per-kind settings live in a `config` jsonb rather
 * than in their own columns (see migration 0004).
 */
export type HomepageSectionKind =
  | "hero"
  | "promo"
  | "category_grid"
  | "product_rail"
  | "content"
  // Fixed-content sections: positionable and hideable from the admin, but
  // their copy stays curated in code — see migration 0005 for why.
  | "trust"
  | "newsletter"
  // Editorial Showcase (migration 0038): heading + real products from a
  // source, in one of two editorial layouts — see ShowcaseConfig below.
  | "showcase";

/**
 * Icons available to a guarantee tile. A fixed set rather than free input:
 * these render as inline SVG, so accepting arbitrary markup would be an XSS
 * hole, and arbitrary image URLs would break the strip's visual rhythm.
 */
export type TrustIconName =
  | "truck"
  | "returns"
  | "payment"
  | "support"
  | "shield"
  | "phone"
  | "gift"
  | "leaf";

export type TrustItem = {
  icon: TrustIconName;
  title: string;
  description: string;
  visible: boolean;
};

/** Where a product rail gets its products. */

export type ProductRailSource =
  | { type: "newest"; limit: number }
  | { type: "sale"; limit: number }
  | { type: "category"; categorySlug: string; limit: number }
  | { type: "collection"; collectionSlug: string; limit: number }
  // Exact products, in the order the owner arranged them — the "Summer
  // Essentials, and I pick precisely these" case.
  | { type: "manual"; productSlugs: string[] }
  // The products ticked «Best sellers» in the product editor — the same list
  // /best-sellers shows (lib/db/catalog.ts's getBestSellerProductsPaged).
  | { type: "best_sellers"; limit: number };

/**
 * The Promotional Banner's optional second banner. Lives in `config`
 * because it's specific to the "promo" kind only — Banner 1 keeps using
 * the block's own shared columns (heading/body/ctaLabel/ctaHref/imageUrl/
 * tabletImageUrl/mobileImageUrl) exactly as before, so a promo block saved
 * before this existed renders identically until an owner actually fills
 * Banner 2 in. Image fields are raw storage paths (like every other path in
 * this config), resolved to public URLs at render time in EditorialBanner.tsx
 * — not pre-resolved here, since HomepageSectionConfig is generic JSON that
 * different kinds interpret differently (same reason `source` above isn't
 * pre-resolved into real Product objects).
 */
export type PromoBanner2Config = {
  desktopImagePath: string | null;
  tabletImagePath: string | null;
  mobileImagePath: string | null;
  imageAlt: string | null;
  heading: string | null;
  body: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
};

/**
 * Where an Editorial Showcase gets its products. The same sources and the
 * same field names as a rail's (ProductRailSource), minus `limit`: how many products a showcase shows is decided by its
 * layout (SHOWCASE_PRODUCT_COUNT), not by the owner — the composition is
 * drawn for that many.
 */
export type ShowcaseSource =
  // bestSellersFirst: the category's products ticked «Best sellers» lead,
  // the rest of the category fills the remaining places in its usual order
  // — so the section never shows fewer products than it would without it.
  | { type: "category"; categorySlug: string; bestSellersFirst?: boolean }
  | { type: "collection"; collectionSlug: string }
  | { type: "sale" }
  | { type: "newest" }
  // productSlugs: «Επιλογή συγκεκριμένων» — the owner's own pick and order
  // from the ticked best sellers. Absent: every ticked best seller, topped
  // up with the newest products (resolveShowcase).
  | { type: "best_sellers"; productSlugs?: string[] }
  | { type: "manual"; productSlugs: string[] };

/**
 * "spread" (A): a large image beside the heading and a list of products.
 * "gallery" (B): the products themselves, as large staggered photos.
 * "both": A, then B straight under it as one section — one heading, one
 *   source, B continuing with the products after A's (never repeating them).
 */
export type ShowcaseLayout = "spread" | "gallery" | "both";

export type ShowcaseConfig = {
  layout: ShowcaseLayout;
  /** spread/both: which side the large image sits on (desktop). */
  imageSide: "left" | "right";
  /** gallery/both: the gallery part on the page background, or the warm surface tone. */
  tone: "white" | "warm";
  source: ShowcaseSource;
};

// What each part of a showcase is drawn for: the Spread's one product over
// the image's corner (desktop) + a list of four; the Gallery's one large +
// two staggered. Under a Spread («A + B μαζί») the Gallery carries four
// beside the large one, in two staggered columns — ten products in all.
export const SPREAD_PRODUCT_COUNT = 5;
export const GALLERY_PRODUCT_COUNT = 3;
export const BOTH_GALLERY_PRODUCT_COUNT = 5;

/** Products each layout shows at most — and so how many its source is asked for. */
export const SHOWCASE_PRODUCT_COUNT: Record<ShowcaseLayout, number> = {
  spread: SPREAD_PRODUCT_COUNT,
  gallery: GALLERY_PRODUCT_COUNT,
  both: SPREAD_PRODUCT_COUNT + BOTH_GALLERY_PRODUCT_COUNT,
};

export type HomepageSectionConfig = {
  /** category_grid: which categories, in which order. Empty = every top-level category, nav order. */
  categorySlugs?: string[];
  /** product_rail: where its products come from. */
  source?: ProductRailSource;
  /** product_rail: optional "see all" destination shown beside the heading. */
  viewAllHref?: string | null;
  /** hero/promo/content/showcase: hide the CTA without losing its configured label/href. */
  showButton?: boolean;
  /** hero only (the page's first): "light" = dark copy straight on bright photos (empty left side on the desktop one, empty top on the phone one). Needs both photos. */
  look?: "light";
  /** showcase only: layout and product source. */
  showcase?: ShowcaseConfig;
  /** trust: the guarantee tiles, in order. Absent = the built-in defaults. */
  items?: TrustItem[];
  /** promo only: the second, independently-configured banner. Absent/undefined = single-banner layout, unchanged. */
  banner2?: PromoBanner2Config;
};

export type HomepageSection = HomepageBlock & {
  kind: HomepageSectionKind;
  config: HomepageSectionConfig;
};

export type ContentPage = {
  id: string;
  title: string;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
};

// Mirrors the CHECK constraint on shop.seo_meta.resource_type — widened by
// migration 0011 so Journal articles store their SEO in the one polymorphic
// table every other resource already uses, rather than growing a second set
// of SEO columns on shop.journal_article.
export type SeoResourceType =
  | "product"
  | "category"
  | "collection"
  | "page"
  | "homepage"
  | "journal_article";

export type SeoOverride = {
  seoTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  socialImageUrl: string | null;
  keywords: string | null;
  robots: "index" | "noindex";
  structuredDataOverride: Record<string, unknown> | null;
};

export type ProductExtra = {
  badgeLabel: string | null;
  badgeTone: "accent" | "success" | "neutral";
  warrantyText: string | null;
  downloadsUrl: string | null;
  // Per-product overrides of the PDP's delivery/returns/payment line — see
  // SiteSettings.pdpDeliveryText/etc for the global default this replaces.
  // Empty/unset (both null here — this projection never carries '') means
  // "use the global default," resolved at the PDP with `||`.
  deliveryTextOverride: string | null;
  returnsTextOverride: string | null;
  paymentTextOverride: string | null;
};

/**
 * Drives whether the consent banner appears at all: no configured analytics
 * service means there is nothing to consent to, so no banner is shown.
 * Pure — safe to call from a Client Component.
 */
export function hasAnyAnalyticsService(settings: AnalyticsSettings | null): boolean {
  if (!settings) return false;
  return Boolean(
    settings.ga4MeasurementId || settings.gtmContainerId || settings.metaPixelId || settings.clarityProjectId
  );
}

// The two real consent categories this store's cookie banner offers — see
// consent-storage.ts's long comment on why there's no third "Preferences"
// category. GA4/GTM/Clarity are analytics; Meta Pixel is marketing (it
// exists to measure/target ads). If a future service belongs to neither
// bucket cleanly, that's the trigger to reconsider the category split, not
// to force it into one of these two.
export function hasAnalyticsService(settings: AnalyticsSettings | null): boolean {
  if (!settings) return false;
  return Boolean(settings.ga4MeasurementId || settings.gtmContainerId || settings.clarityProjectId);
}

export function hasMarketingService(settings: AnalyticsSettings | null): boolean {
  if (!settings) return false;
  return Boolean(settings.metaPixelId);
}
