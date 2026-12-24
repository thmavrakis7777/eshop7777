import type { Metadata } from "next";
import { AnnouncementBar } from "@/components/layout/AnnouncementBar";
import { PromoBannerBar } from "@/components/layout/PromoBannerBar";
import { TopBars } from "@/components/layout/TopBars";
import { ConsentBanner } from "@/components/layout/ConsentBanner";
import { AnalyticsScripts } from "@/components/layout/AnalyticsScripts";
import { TrafficSourceRecorder } from "@/components/layout/TrafficSourceRecorder";
import { Header } from "@/components/layout/Header";
import { resolvePhoneOrders } from "@/components/layout/PhoneOrders";
import { getNavItems, type NavItem } from "@/lib/data/navigation";
import { Footer } from "@/components/layout/Footer";
import { CartUIProvider } from "@/components/cart/CartUIProvider";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { AddToCartToast } from "@/components/cart/AddToCartToast";
import { WishlistProvider } from "@/components/wishlist/WishlistProvider";
import { siteUrl } from "@/lib/site-config";
import { safeJsonLd } from "@/lib/json-ld";
import { getBranding } from "@/lib/data/branding";
import type { SiteSettings } from "@/lib/data/site-settings";
import { getNavCategories, toMenuCategories } from "@/lib/data/categories";
import { SessionProvider } from "@/components/session/SessionProvider";
import { getPromoBanner } from "@/lib/data/promo-banner";
import { getSiteSettings } from "@/lib/data/site-settings";
import { getAnalyticsSettings } from "@/lib/data/analytics-settings";
import { getPublishedLegalPages } from "@/lib/data/content-pages";
import { getNationwideFreeShippingThresholdCents } from "@/lib/data/checkout";
import { resolveStockInquiryContact } from "@/lib/whatsapp";
import { hasAnyAnalyticsService } from "@/lib/content-types";
import { compactHoursLines, parseOpeningHours } from "@/lib/opening-hours";
import { storeLocationJsonLd, storeMapsUrl, storeProfileSameAs } from "@/lib/maps";

/**
 * Everything the shop wears: announcement bar, promo banner, header, footer,
 * cart drawer, wishlist provider, consent banner, analytics.
 *
 * A route group, so the URLs are unchanged — /kalathi is still /kalathi. The
 * only reason it exists is to stop /admin inheriting any of this.
 */

// Built per-request rather than at module scope: `name`, `logo` and `sameAs`
// all come from admin-editable settings now, so a module-level constant would
// freeze the pre-rename brand into structured data. `logo`/`sameAs` are still
// omitted when there's nothing real to point at — a broken logo URL in
// JSON-LD is worse for SEO than omitting it.
//
// "Store" (a LocalBusiness subtype, itself an Organization) rather than the
// generic Organization this used to emit — this is a real, visitable
// Heraklion store, not a web-only business, and Store is the accurate
// schema.org type for it. Every field the old Organization emitted
// (name/url/logo/sameAs/contactPoint) is preserved unchanged; this only adds
// to it.
//
// `address` and `businessHours` deliberately stop short of full structured
// data:
//
// - `contactAddress` (content-types.ts) is one free-text admin field — see
//   its "type: text" input in admin/content/layout and the footer's own
//   `whitespace-pre-line` rendering of it verbatim (Footer.tsx). Nothing in
//   the data model marks where the street ends and the town begins, so
//   storeLocationJsonLd (lib/maps.ts) splits it into streetAddress/
//   postalCode/addressLocality only when parseStoreAddress can read it
//   unambiguously ("ΣΦΑΚΙΑΝΑΚΗ 4, 71201, Ηράκλειο Κρήτης" can be); any other
//   shape goes into `streetAddress` whole, as before, since a guessed split
//   publishes a wrong address to search engines — worse than an accurate
//   but less-decomposed one. `addressCountry` is a safe, already-established
//   constant (checkout hardcodes the same "GR" for every order —
//   lib/db/checkout.ts). The same helper adds `geo` and `hasMap` from the
//   store's own Google Maps listing.
// - `businessHours` is the same kind of single free-text field, with no
//   per-day structure. openingHoursSpecification needs real dayOfWeek/opens/
//   closes values, so it's emitted only when parseOpeningHours()
//   (lib/opening-hours.ts) can read the whole text unambiguously — e.g.
//   "Δευ-Παρ 09:00-14:00 & 17:30-21:00, Σάβ 09:00-14:00". Anything it
//   doesn't fully understand omits the field rather than publishing a
//   guessed schedule; the text itself still shows wherever it's rendered.
//
// `vatID` is the ΑΦΜ from Settings, emitted as entered: a public business
// identifier (it already appears on every invoice) and one of the stronger
// signals tying this site to the registered business behind it.
function buildLocalBusinessJsonLd(
  storeName: string,
  logoUrl: string | null,
  settings: SiteSettings | null
) {
  // Social profiles from Settings first, then the Google Business Profile
  // (lib/maps.ts) — the one profile that exists whether or not the social
  // fields are filled in, and the strongest link between this site and the
  // Heraklion shop in Google's own data.
  const sameAs = [
    ...[settings?.facebookUrl, settings?.instagramUrl, settings?.tiktokUrl].filter(
      (url): url is string => Boolean(url)
    ),
    ...storeProfileSameAs(settings?.contactAddress),
  ];
  const openingHours = parseOpeningHours(settings?.businessHours);
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    name: storeName,
    url: siteUrl,
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(settings?.contactPhone ? { telephone: settings.contactPhone } : {}),
    ...(settings?.contactEmail ? { email: settings.contactEmail } : {}),
    ...storeLocationJsonLd(settings?.contactAddress),
    ...(settings?.vatNumber ? { vatID: settings.vatNumber } : {}),
    ...(openingHours ? { openingHoursSpecification: openingHours } : {}),
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "customer service",
        areaServed: "GR",
        availableLanguage: ["el", "en"],
        ...(settings?.contactEmail ? { email: settings.contactEmail } : {}),
        ...(settings?.contactPhone ? { telephone: settings.contactPhone } : {}),
      },
    ],
  };
}

// /anazitisi is a real server-side search (lib/search.ts) with its own `q`
// param — genuinely qualifies for a SearchAction, not added speculatively.
// Google retired the sitelinks search box UI in 2024, so the practical
// payoff is now small, but the markup itself is still valid/harmless.
function buildWebsiteJsonLd(storeName: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: storeName,
    url: siteUrl,
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${siteUrl}/anazitisi?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };
}

/**
 * Storefront-wide metadata, resolved from admin settings.
 *
 * Deliberately here and not in the root layout: the root is shared with
 * /admin and does no data fetching on purpose (see its own comment), so
 * putting a settings read there would make every admin page pay for it. A
 * nested layout's `title.template` correctly overrides the parent's, which
 * is what makes the shop renameable without touching the root.
 *
 * The root layout keeps the static site-config values as the build-time
 * fallback, so a missing settings row or an unreachable database still
 * renders sane metadata rather than nothing.
 */
export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  return {
    // `absolute`, not `default`: a nested layout's own default title still
    // goes through the ROOT layout's "%s | <store>" template, so every page
    // that sets no title of its own (the 404 above all) came out as
    // "MAVRAKIS HOME | MAVRAKIS HOME". The template below still applies to
    // this layout's children as before.
    title: { absolute: branding.defaultSeoTitle, template: `%s | ${branding.storeName}` },
    description: branding.defaultSeoDescription,
    ...(branding.faviconUrl ? { icons: { icon: branding.faviconUrl } } : {}),
    openGraph: {
      type: "website",
      locale: "el_GR",
      siteName: branding.storeName,
      title: branding.defaultSeoTitle,
      description: branding.defaultSeoDescription,
      url: siteUrl,
      ...(branding.ogImageUrl ? { images: [{ url: branding.ogImageUrl }] } : {}),
    },
    // Card type only. Title, description and image are left out on purpose:
    // when this layout set them, every page without its own `twitter` block
    // (Πληρωμές, Cookies, Επικοινωνία, …) announced the bare store name and
    // the site-wide description. Left unset, Next fills each page's twitter
    // tags from that page's own openGraph (resolve-metadata postProcessMetadata).
    twitter: { card: "summary_large_image" },
  };
}

/**
 * The upper limit on how long any cached storefront page lives: a route
 * segment's `revalidate` applies to everything below it, and Next uses the
 * shortest one in play. Pages that read cookies or the query string
 * (/kalathi, /checkout, /logariasmos, /anazitisi, the paged listings) still
 * render per request, as before. Dashboard saves refresh cached pages at
 * once; this is the safety net for anything a save doesn't reach. Cached
 * data read below must not live shorter (lib/cache-lifetime.ts), or it
 * shortens every page with it.
 * PAGE_CACHING_SPEC.md.
 */
export const revalidate = 86400;

export default async function StorefrontLayout({ children }: { children: React.ReactNode }) {
  // No cookie reads here, on purpose: the cart and the sign-in state load
  // in the browser (SessionProvider → /api/session). A cookie read in this
  // layout renders every page of the shop per request, which is what kept
  // the whole storefront uncacheable (PAGE_CACHING_SPEC.md, B2).
  const [
    categories, settings, configuredNav, branding, promoBanner, analyticsSettings,
    legalPages, nationwideFreeShippingThresholdCents,
  ] = await Promise.all([
      getNavCategories(),
      getSiteSettings(),
      getNavItems(),
      getBranding(),
      getPromoBanner(),
      getAnalyticsSettings(),
      getPublishedLegalPages(),
      getNationwideFreeShippingThresholdCents(),
    ]);

  // Permanent fallback, not a migration step: a shop that has never opened
  // the navigation screen still gets a working menu of its top-level
  // categories, exactly as before this feature existed.
  const navItems: NavItem[] =
    configuredNav.length > 0
      ? configuredNav
      : categories.map((c) => ({
          id: c.handle,
          label: c.name,
          href: `/`,
          destinationType: "category" as const,
          categorySlug: c.handle,
          textColor: null,
          backgroundColor: null,
          hoverColor: null,
        }));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(
            buildLocalBusinessJsonLd(branding.storeName, branding.logoUrl, settings)
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(buildWebsiteJsonLd(branding.storeName)) }}
      />
      <a
        href="#main-content"
        className="sr-only-focusable fixed left-4 top-4 z-50 rounded-sm bg-ink px-4 py-2 text-sm text-white"
      >
        Μετάβαση στο περιεχόμενο
      </a>
      <CartUIProvider>
        <SessionProvider>
          <WishlistProvider>
            <TopBars>
              <AnnouncementBar
                text={settings?.announcementText ?? null}
                phoneOrders={resolvePhoneOrders(settings)}
              />
              {promoBanner && <PromoBannerBar banner={promoBanner} />}
            </TopBars>
            <Header
              // Header is a client component: its props ship in every page's
              // RSC payload, so it gets only the fields the menus read, not
              // the full tree Footer (a server component) can take as-is.
              categories={toMenuCategories(categories)}
              navItems={navItems}
              storeName={branding.storeName}
              logoUrl={branding.logoUrl}
              contact={{
                phone: settings?.contactPhone?.trim() || null,
                address: settings?.contactAddress?.trim() || null,
                hours: compactHoursLines(settings?.businessHours),
                mapsUrl: storeMapsUrl(settings?.contactAddress),
              }}
            />
            <main id="main-content" className="flex-1">
              {children}
            </main>
            <Footer
              categories={categories}
              settings={settings}
              storeName={branding.storeName}
              logoUrl={branding.logoUrl}
              legalPages={legalPages}
              showCookieSettings={hasAnyAnalyticsService(analyticsSettings)}
            />
            <CartDrawer
              cartMessage={settings?.cartMessage ?? null}
              freeShippingThresholdCents={nationwideFreeShippingThresholdCents}
              stockInquiry={resolveStockInquiryContact(settings)}
            />
            <AddToCartToast />
          </WishlistProvider>
        </SessionProvider>
      </CartUIProvider>
      <ConsentBanner settings={analyticsSettings} />
      <AnalyticsScripts settings={analyticsSettings} />
      <TrafficSourceRecorder />
    </>
  );
}
