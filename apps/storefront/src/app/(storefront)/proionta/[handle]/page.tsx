import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/category/Breadcrumbs";
import { AddToCartButton } from "@/components/product/AddToCartButton";
import { RecentlyViewed } from "@/components/product/RecentlyViewed";
import { RecentlyViewedTracker } from "@/components/product/RecentlyViewedTracker";
import { RememberShoppingPage } from "@/components/layout/RememberShoppingPage";
import { ViewContentTracker } from "@/components/product/ViewContentTracker";
import {
  ColourSelectionProvider,
  SelectedStockStatus,
  SelectedVariantCode,
  SelectedVariantEan,
} from "@/components/product/ColourSelection";
import { AskAboutProduct } from "@/components/product/AskAboutProduct";
import { ProductCharacteristics } from "@/components/product/ProductCharacteristics";
import { ProductWarranty } from "@/components/product/ProductWarranty";
import { BoughtTogether, canShowCompanion } from "@/components/product/BoughtTogether";
import { ProductRail } from "@/components/home/ProductRail";
import { ProductRailSkeleton } from "@/components/home/ProductRailSkeleton";
import { ProductImage } from "@/components/ui/ProductImage";
import { ProductGallery } from "@/components/product/ProductGallery";
import { Stars } from "@/components/ui/Stars";
import { WishlistButton } from "@/components/wishlist/WishlistButton";
import { categoryPathHref, getCategoryTrail } from "@/lib/data/categories";
import { getActiveProductSlugs, getProductByCode, getProductByHandle, getProductGallery, getRelatedProducts } from "@/lib/data/products";
import { companionCodesFor } from "@/lib/bought-together";
import type { Product } from "@/lib/types";
import { getProductExtra } from "@/lib/data/product-extras";
import { getSiteSettings } from "@/lib/data/site-settings";
import { getSeoOverride } from "@/lib/data/seo";
import { resolveStockInquiryContact } from "@/lib/whatsapp";
import { discountPercent, formatPrice, formatPriceFrom } from "@/lib/format";
import { siteUrl } from "@/lib/site-config";
import { safeJsonLd } from "@/lib/json-ld";
import { indexableImageUrl } from "@/lib/images/indexable";
import { photosPrimaryFirst, primaryPhotoUrl } from "@/lib/product-photos";
import { ON_ORDER_DELIVERY_TEXT, stockStateOf, type StockState } from "@/lib/stock";

// Google's values for the three stock states: «Κατόπιν παραγγελίας» is
// BackOrder — orderable now, shipped once it arrives from the supplier.
const SCHEMA_AVAILABILITY: Record<StockState, string> = {
  in_stock: "https://schema.org/InStock",
  on_order: "https://schema.org/BackOrder",
  sold_out: "https://schema.org/OutOfStock",
};

// The «Παράδοση:» line for a product a courier won't carry (0045).
const NO_COURIER_DELIVERY_TEXT = "Μόνο παραλαβή από το κατάστημα ή παράδοση εντός Ηρακλείου";

// Below the fold and independent of everything else on the page — its own
// Suspense boundary so a slow related-products query doesn't gate the PDP.
async function RelatedProducts({ product }: { product: Product }) {
  const relatedProducts = await getRelatedProducts(product);
  return <ProductRail title="Σχετικά προϊόντα" products={relatedProducts} />;
}

type Props = { params: Promise<{ handle: string }> };

/**
 * Cached for everyone (ISR) and rendered for every active product during the
 * deploy (PAGE_CACHING_SPEC.md); a product added later renders on its first
 * visit. It used to be first visit for all of them, so a crawler opening many
 * products at once right after a deploy filled the database's 40 connection
 * slots and got error pages (2026-12-20). Nothing per-visitor is rendered here: the
 * cart, wishlist and recently-viewed all fill in on the client. A product
 * save in the dashboard refreshes this page at once, and a placed order
 * refreshes the pages of the products it sold (completeCheckoutAction), so
 * stock shown here follows real sales. The day is only the safety net.
 */
export const revalidate = 86400;

export async function generateStaticParams(): Promise<{ handle: string }[]> {
  return (await getActiveProductSlugs()).map((handle) => ({ handle }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const product = await getProductByHandle(handle);
  if (!product) return {};

  // Admin-editable SEO overrides (Admin-first platform, Phase A) — every
  // field intelligently falls back to the existing generated default when
  // left empty, never a blank title/description.
  const seo = await getSeoOverride("product", product.id);
  const title = seo?.seoTitle || product.title;
  const description = seo?.metaDescription || product.shortDescription || product.title;
  const canonicalPath = seo?.canonicalUrl || `/proionta/${product.handle}`;
  // Falls back to the product's own real photo when no admin override is
  // set — found missing in a full project audit (mirrors the pattern
  // journal/[slug]/page.tsx already uses). Before real product photography
  // existed this always resolved to nothing anyway; now that Supabase
  // Storage uploads are live, sharing a product link with no override
  // should still show that product's real image, not no image at all.
  // The photo the page opens on (a sold-out colour's isn't), at an address
  // crawlers may index (lib/images/indexable.ts).
  const sharedPhoto = seo?.socialImageUrl || primaryPhotoUrl(product);
  const image = sharedPhoto ? indexableImageUrl(sharedPhoto) : null;

  return {
    // RootLayout's title template appends " | STIA" to every plain string
    // title — correct for the generated default, but an admin-entered SEO
    // Title is meant to be the exact, final <title> tag they typed, not run
    // through that template again (which would double up the site name).
    // `absolute` opts out of the parent template for this one page.
    title: seo?.seoTitle ? { absolute: seo.seoTitle } : title,
    description,
    alternates: { canonical: canonicalPath },
    ...(seo?.robots === "noindex" ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: seo?.ogTitle || title,
      description: seo?.ogDescription || description,
      url: `${siteUrl}${canonicalPath}`,
      ...(image ? { images: [{ url: image, alt: product.title }] } : {}),
    },
    // Without its own `twitter` block, this page silently inherited the
    // root layout's generic site-wide one (Next only replaces a parent
    // metadata key when the child declares that same key) — found missing
    // here and on every category route in the same audit.
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: seo?.ogTitle || title,
      description: seo?.ogDescription || description,
      ...(image ? { images: [image] } : {}),
    },
    ...(seo?.keywords ? { keywords: seo.keywords } : {}),
  };
}

export default async function ProductPage({ params }: Props) {
  const { handle } = await params;
  const product = await getProductByHandle(handle);
  if (!product) notFound();

  // getCategoryTrail returns the whole chain of ancestors, not just the
  // immediate parent, and reads the category tree the layout's nav has
  // already loaded on this request — so it costs no query at all, where the
  // parent lookup it replaces cost one. The chain is what makes the
  // breadcrumb links work: a third-level category's URL contains its
  // grandparent, so a product in Τηγάνια used to link to /mageirika-skeyi
  // and /mageirika-skeyi/tigania, both of which 404. Related products moved
  // to their own Suspense boundary below (see RelatedProducts) — below the
  // fold and independent, no reason for it to gate the rest of the page.
  // The «Συνήθως αγοράζεται μαζί» companions are not: they sit right under
  // the add-to-cart button, so streaming them in later would push the
  // details below down — fetched here, in parallel, instead.
  const [categoryTrail, seo, extra, siteSettings, gallery, companionResults] = await Promise.all([
    product.categoryHandle ? getCategoryTrail(product.categoryHandle) : undefined,
    getSeoOverride("product", product.id),
    getProductExtra(product.id),
    getSiteSettings(),
    getProductGallery(product.id),
    Promise.all(companionCodesFor(product).map(getProductByCode)),
  ]);
  const companions = companionResults.filter((c) => canShowCompanion(c, product));

  // Per-product override, falling back to the site-wide default — both
  // owner-editable (product edit page / Content → Header & Footer). `||` not
  // `??`: an override saved as '' means "cleared back to the default," not
  // "show a blank line" (this schema's empty-string-is-unset convention).
  // «Κατόπιν παραγγελίας» (lib/stock.ts) replaces the usual delivery time:
  // the units aren't on the shelf, so that promise wouldn't hold.
  const stockState = stockStateOf(product.variants);
  // A product a courier won't carry (0045 — gas cartridges) can't promise
  // the site-wide "2-3 εργάσιμες σε όλη την Ελλάδα"; an owner's own
  // per-product text still wins.
  const deliveryText =
    stockState === "on_order"
      ? ON_ORDER_DELIVERY_TEXT
      : extra?.deliveryTextOverride ||
        (product.noCourier ? NO_COURIER_DELIVERY_TEXT : null) ||
        siteSettings?.pdpDeliveryText ||
        "2-3 εργάσιμες σε όλη την Ελλάδα";
  const returnsText = extra?.returnsTextOverride || siteSettings?.pdpReturnsText || "Δωρεάν εντός 30 ημερών";
  const paymentText = extra?.paymentTextOverride || siteSettings?.pdpPaymentText || "Αντικαταβολή κατά την παράδοση";
  const stockInquiry = resolveStockInquiryContact(siteSettings);
  const discount = product.priceRange ? null : discountPercent(product.price, product.compareAtPrice);

  // Search engines get every photo at an address they may index
  // (lib/images/indexable.ts), and the one the page opens on comes first.
  const primaryPhoto = primaryPhotoUrl(product);
  const schemaPhotos = photosPrimaryFirst(
    gallery.map((g) => g.url),
    primaryPhoto
  ).map(indexableImageUrl);

  // Tied together by @id: the page's main image is this one, its subject is
  // the Product below. One Product entity per page, as before.
  const pageUrl = `${siteUrl}${seo?.canonicalUrl || `/proionta/${product.handle}`}`;
  const productId = `${pageUrl}#product`;
  const webPageId = `${pageUrl}#webpage`;
  const webPageJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": webPageId,
    url: pageUrl,
    name: seo?.seoTitle || product.title,
    mainEntity: { "@id": productId },
    ...(primaryPhoto
      ? { primaryImageOfPage: { "@type": "ImageObject", url: indexableImageUrl(primaryPhoto) } }
      : {}),
  };

  const eans = new Set(product.variants.map((v) => v.ean));
  const sharedEan = eans.size === 1 ? [...eans][0] : undefined;
  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": productId,
    mainEntityOfPage: { "@id": webPageId },
    name: product.title,
    description: product.shortDescription || product.title,
    // Only when a real photo exists — no placeholder/fabricated image URL,
    // same "only what's populated" rule as material/weight below. Every
    // photo when there are several (schema.org takes a list), main first.
    ...(primaryPhoto
      ? { image: schemaPhotos.length > 1 ? schemaPhotos : indexableImageUrl(primaryPhoto) }
      : {}),
    // Medusa's real variant SKU — the same value shown as "Κωδικός
    // προϊόντος" below. Omitted rather than faked when a variant has none.
    ...(product.code ? { sku: product.code } : {}),
    // The barcode (0046), once entered. Only when every variant carries the
    // same one (the usual case: one barcode for every colour, 0047) — the
    // page's single Product stands for all of them, and one colour's own
    // barcode would misstate the others.
    ...(sharedEan ? { gtin: sharedEan } : {}),
    // Real Medusa product attributes, same "only what's populated" rule as
    // the visible Characteristics section (§4 of the spec) — schema.org's
    // QuantitativeValue shape for weight/dimensions.
    ...(product.characteristics?.material ? { material: product.characteristics.material } : {}),
    ...(product.characteristics?.weightGrams != null
      ? { weight: { "@type": "QuantitativeValue", value: product.characteristics.weightGrams, unitCode: "GRM" } }
      : {}),
    // Only when the owner entered one — an unbranded product gets no `brand`
    // rather than the store's name, which would misstate the manufacturer.
    ...(product.brand ? { brand: { "@type": "Brand", name: product.brand } } : {}),
    // The same trail the visible breadcrumbs use, most general first, in the
    // ">"-separated form Google reads as a category path.
    ...(categoryTrail?.length ? { category: categoryTrail.map((c) => c.name).join(" > ") } : {}),
    // AggregateOffer (not a single Offer) when variants don't share one
    // price — a single `price` would be schema.org-incorrect once it's only
    // true for one of several variants.
    offers: product.priceRange
      ? {
          "@type": "AggregateOffer",
          priceCurrency: product.priceRange.min.currencyCode,
          lowPrice: product.priceRange.min.amount,
          highPrice: product.priceRange.max.amount,
          offerCount: product.variants.length,
          availability: SCHEMA_AVAILABILITY[stockState],
          url: `${siteUrl}/proionta/${product.handle}`,
        }
      : {
          "@type": "Offer",
          priceCurrency: product.price.currencyCode,
          price: product.price.amount,
          // Sold by the metre (LENGTH_SALES_SPEC.md): the price is per metre
          // (UN/CEFACT unit code MTR), so Google doesn't read 3,00 € as the
          // price of the whole product.
          ...(product.length
            ? {
                priceSpecification: {
                  "@type": "UnitPriceSpecification",
                  price: product.price.amount,
                  priceCurrency: product.price.currencyCode,
                  unitCode: "MTR",
                  referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: "MTR" },
                },
              }
            : {}),
          availability: SCHEMA_AVAILABILITY[stockState],
          url: `${siteUrl}/proionta/${product.handle}`,
        },
    // Admin-editable escape hatch for the rare product that needs a real
    // structured-data field this generator doesn't produce — merged on top
    // rather than replacing wholesale, so a partial override (e.g. just
    // `brand`) doesn't silently drop sku/offers/material.
    ...(seo?.structuredDataOverride ?? {}),
  };

  const breadcrumbItems = [
    ...(categoryTrail ?? []).map((c, i) => ({
      label: c.name,
      href: categoryPathHref(categoryTrail!.slice(0, i), c),
    })),
    { label: product.title, href: `/proionta/${product.handle}` },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(productJsonLd) }} />
      <RecentlyViewedTracker handle={product.handle} />
      <RememberShoppingPage signature={product.handle} />
      <ViewContentTracker id={product.id} title={product.title} priceAmount={product.price.amount} />
      <Breadcrumbs items={breadcrumbItems} />

      {/* Colour products: the chosen colour drives the gallery, the dots,
          the stock line and the code below (COLOR_VARIANTS_SPEC.md). */}
      <ColourSelectionProvider handle={product.handle} variants={product.variants}>
      {/* Computers: the photo column is never wider (so, being square, never
          taller) than what fits under the header in one screen, and the
          characteristics and description sit in the right column —
          characteristics beside delivery/returns on wide screens, under
          them on narrower ones (owner, 2026-12-31).
          Phones keep the source order: photo, buying, delivery, description,
          characteristics. ProductPageSkeleton uses the same photo width. */}
      <div className="container-shell mt-4 grid grid-cols-1 gap-8 md:mt-8 md:grid-cols-[minmax(18rem,min(50%_-_1.5rem,100svh_-_17rem))_minmax(0,1fr)] md:grid-rows-[auto_auto_auto_1fr] md:gap-x-12 md:gap-y-0 xl:grid-cols-[minmax(18rem,min(50%_-_1.5rem,100svh_-_17rem))_minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[auto_auto_1fr]">
        {/* The sticky box sits inside a full-height cell, so it stops at the
            end of the product instead of sliding over what follows. */}
        <div className="min-w-0 md:col-start-1 md:row-start-1 md:row-end-5 xl:row-end-4">
          <div className="relative md:sticky md:top-24">
            {gallery.length > 0 ? (
              // Preloads its first photo — the page's LCP element on every
              // viewport (Speed audit PERF-007/SPD-03), see ProductGallery.
              <ProductGallery images={gallery} title={product.title} sizes="(min-width: 768px) 50vw, 100vw" />
            ) : (
              // No photo yet: the same placeholder tile as before.
              <ProductImage
                imageUrl={null}
                label={product.title}
                tone={product.placeholderTone}
                sizes="(min-width: 768px) 50vw, 100vw"
              />
            )}
            <WishlistButton
              handle={product.handle}
              title={product.title}
              className="absolute right-3 top-3 rounded-full bg-bg/90 p-2.5 text-ink backdrop-blur-sm transition-transform duration-150 ease-out hover:scale-110 active:scale-95"
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col md:col-start-2 md:row-start-1 xl:col-end-4">
          {extra?.badgeLabel && (
            <span
              className={`mb-2 inline-flex w-fit rounded-sm px-2 py-1 text-[11px] font-medium tracking-wide ${
                extra.badgeTone === "accent"
                  ? "bg-accent text-white"
                  : extra.badgeTone === "success"
                    ? "bg-success text-white"
                    : "bg-surface text-ink"
              }`}
            >
              {extra.badgeLabel}
            </span>
          )}
          <h1 className="text-3xl text-ink md:text-4xl">{product.title}</h1>

          {product.rating !== undefined && (
            <div className="mt-3">
              <Stars rating={product.rating} count={product.reviewCount} />
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`text-2xl font-semibold ${discount ? "text-danger" : "text-ink"}`}>
              {product.priceRange ? formatPriceFrom(product.priceRange.min) : formatPrice(product.price)}
              {product.length && <span className="text-base font-normal text-ink-muted"> / μέτρο</span>}
            </span>
            {!product.priceRange && product.compareAtPrice && (
              <span className="text-base text-ink-muted line-through">
                <span className="sr-only">Αρχική τιμή: </span>
                {formatPrice(product.compareAtPrice)}
              </span>
            )}
            {discount && (
              <span className="self-center rounded-sm bg-danger px-2 py-1 text-sm font-semibold leading-none tabular-nums text-white">
                <span className="sr-only">Έκπτωση </span>-{discount}%
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-ink-muted">Η τιμή περιλαμβάνει ΦΠΑ</p>

          <SelectedStockStatus fallback={stockState} className="mt-4" />

          <div className="mt-3">
            <AddToCartButton
              product={product}
              stockInquiry={stockInquiry}
              className="w-full rounded-sm bg-ink px-6 py-4 text-sm font-medium text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 md:w-auto md:px-10"
            />
          </div>

          {/* Said right under the button, before the customer adds it — not
              only at checkout, where it would come as a surprise. Checkout
              enforces it (getShippingOptionsForCart) and repeats it. */}
          {product.noCourier && (
            <p className="mt-4 rounded-sm border border-border bg-surface px-4 py-3 text-sm text-ink">
              Δεν αποστέλλεται με courier. Διατίθεται μόνο με παραλαβή από το κατάστημά μας ή με παράδοση από
              εμάς εντός Ηρακλείου. Αν το παραγγείλεις μαζί με άλλα προϊόντα, ισχύει το ίδιο για όλη την
              παραγγελία.
            </p>
          )}

          {companions.length > 0 && <BoughtTogether companions={companions} />}
        </div>

        <div className="mt-2 min-w-0 self-start border-t border-border pt-6 md:col-start-2 md:row-start-2 md:mt-6">
          <dl className="flex flex-col gap-3 text-sm">
            {product.code && (
              <div>
                <dt className="inline text-ink-muted">Κωδικός προϊόντος:</dt>{" "}
                <dd className="inline text-ink">
                  <SelectedVariantCode fallback={product.code} />
                </dd>
              </div>
            )}
            <SelectedVariantEan fallback={product.variants[0]?.ean ?? null} />
            <div>
              <dt className="inline text-ink-muted">Παράδοση:</dt> <dd className="inline text-ink">{deliveryText}</dd>
            </div>
            <div>
              <dt className="inline text-ink-muted">Επιστροφές:</dt>{" "}
              <dd className="inline text-ink">{returnsText}</dd>
            </div>
            {/* Editable from Settings → Content → Header & Footer (global
                default) or this product's own edit page (override) — see
                MIGRATION_PLAN.md. Reconciled with what checkout can actually
                offer by default: only "Αντικαταβολή" until real payment
                methods are configured (Settings → Payments). */}
            <div>
              <dt className="inline text-ink-muted">Πληρωμή:</dt> <dd className="inline text-ink">{paymentText}</dd>
            </div>
          </dl>
          {/* Down here, not under the button, so it never competes with
              «Προσθήκη στο καλάθι» (owner, 2026-12-31). */}
          <AskAboutProduct
            title={product.title}
            code={product.code}
            whatsappPhone={stockInquiry.whatsappPhone}
            contactPhone={stockInquiry.contactPhone}
          />
        </div>

        {product.shortDescription && (
          <section className="mt-4 min-w-0 md:col-start-2 md:row-start-4 md:mt-6 md:border-t md:border-border md:pt-6 xl:col-end-4 xl:row-start-3">
            <h2 className="font-display text-xl text-ink md:text-base">Περιγραφή</h2>
            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink-muted md:mt-3">
              {product.shortDescription}
            </p>
          </section>
        )}

        <ProductCharacteristics characteristics={product.characteristics} brand={product.brand} />
      </div>
      </ColourSelectionProvider>

      <ProductWarranty extra={extra} />

      <Suspense fallback={<ProductRailSkeleton title="Σχετικά προϊόντα" />}>
        <RelatedProducts product={product} />
      </Suspense>
      <RecentlyViewed excludeHandle={product.handle} />
    </>
  );
}
