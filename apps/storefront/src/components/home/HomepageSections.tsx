import { Suspense, type ReactNode } from "react";
import { Hero, type OfferCategoryLink } from "@/components/home/Hero";
import { CategoryGrid } from "@/components/home/CategoryGrid";
import { ProductRail } from "@/components/home/ProductRail";
import { ProductRailSkeleton } from "@/components/home/ProductRailSkeleton";
import { EditorialBanner } from "@/components/home/EditorialBanner";
import { EditorialShowcase } from "@/components/home/EditorialShowcase";
import { ContentSection } from "@/components/home/ContentSection";
import { ScrollReveal } from "@/components/home/ScrollReveal";
import { TrustStrip } from "@/components/home/TrustStrip";
import { Newsletter } from "@/components/home/Newsletter";
import { resolveRailProducts, resolveShowcase } from "@/lib/data/homepage-sections";
import { SHOWCASE_PRODUCT_COUNT, type HomepageSection } from "@/lib/content-types";
import type { NavCategory } from "@/lib/types";

/**
 * Renders one homepage section group.
 *
 * The homepage is a list of owner-arranged sections now, so this is the one
 * place that maps a stored `kind` onto real UI. Adding a section type means
 * a case here and a case in the admin form — nothing else.
 *
 * Sections that resolve to nothing render nothing: a rail whose category was
 * deleted, or a category grid whose picked categories no longer exist, must
 * leave no empty heading behind. That check lives in each leaf component so
 * the rule can't be forgotten at a call site.
 */

// Each rail resolves its own products inside its own Suspense boundary, so a
// slow rail streams in independently instead of gating the whole page.
async function RailSection({ section }: { section: HomepageSection }) {
  const products = await resolveRailProducts(section.config.source);
  if (products.length === 0) return null;
  // A best-sellers rail always has a page of its own, so its «Δείτε όλα»
  // shows even when no link was entered for the section (owner, 2026-12-24).
  const viewAllHref =
    section.config.viewAllHref || (section.config.source?.type === "best_sellers" ? "/best-sellers" : undefined);
  return (
    <ProductRail
      title={section.heading ?? ""}
      viewAllHref={viewAllHref}
      products={products}
      waitForPageLoad
      size="large"
    />
  );
}

// Same streaming as a rail: each showcase resolves its own source inside its
// own Suspense boundary.
async function ShowcaseSection({
  section,
  categories,
  number,
  eager,
}: {
  section: HomepageSection;
  categories: NavCategory[];
  number: number;
  eager: boolean;
}) {
  const config = section.config.showcase;
  if (!config) return null;
  const data = await resolveShowcase(config.source, SHOWCASE_PRODUCT_COUNT[config.layout], categories);
  return <EditorialShowcase section={section} data={data} number={number} eager={eager} />;
}

// Holds the showcase's place while its products load, so the sections below
// don't jump up and back. Roughly its real height per breakpoint; invisible.
function ShowcasePlaceholder() {
  return <div aria-hidden="true" className="mt-16 h-[76rem] md:mt-24 md:h-[80rem] lg:h-[58rem]" />;
}

function pickCategories(all: NavCategory[], slugs: string[] | undefined): NavCategory[] {
  // No explicit picks = every top-level category in nav order, which is what
  // the hardcoded grid did before this was configurable.
  if (!slugs?.length) return all;
  // The admin field (HomepageSectionBuilder's "Κατηγορίες" textarea) is free
  // text, one slug per line, with no autocomplete — and every category link
  // elsewhere on the site renders as "/{handle}", so typing "/kouzina"
  // instead of "kouzina" here is an easy, understandable mistake. Without
  // this normalization a stray leading slash silently drops that category
  // from the grid entirely (confirmed live: a section with 7 configured
  // slugs, all prefixed with "/", rendered zero tiles). Ordered by the
  // owner's arrangement, not nav order — and still silently skips a
  // category that's genuinely been deleted or deactivated.
  return slugs
    .map((slug) => slug.trim().replace(/^\/+/, ""))
    .flatMap((slug) => all.find((c) => c.handle === slug) ?? []);
}

export function HomepageSectionGroup({
  group,
  categories,
  storeName,
  isFirstGroup = false,
  isFirstHero = true,
  showcaseNumber = 1,
  offerCategories,
}: {
  group: HomepageSection[];
  categories: NavCategory[];
  storeName: string;
  // This group's place among the page's showcases (1, 2, …) — the number on
  // an Editorial Showcase's rule. Ignored by every other kind.
  showcaseNumber?: number;
  // Only true for groups[0] in the caller's map — see (storefront)/page.tsx.
  // Gates Hero's full-viewport-on-mobile/tablet treatment to whichever Hero
  // actually opens the page, not any later one an admin might add.
  isFirstGroup?: boolean;
  // Whether this is the page's first Hero group — the only one whose heading
  // is the page's <h1>; every later Hero gets an <h2>. Not the same as
  // isFirstGroup: the page may open with another kind of section.
  isFirstHero?: boolean;
  // For the «ΠΡΟΣΦΟΡΕΣ» Hero's category buttons; other sections ignore it.
  offerCategories?: OfferCategoryLink[];
}) {
  const first = group[0];

  // The group that opens the page is never wrapped in ScrollReveal: the
  // reveal starts at opacity 0 in the server HTML and only lifts after the
  // JS bundle downloads, hydrates and plays a 500 ms fade, so an already-
  // loaded hero image stayed invisible for 0.9–4.3 s and that wait *was*
  // the homepage's LCP (Speed audit PERF-001/SPD-02). Later heroes and
  // promos keep the reveal — they're below the fold, where the fade is the
  // intended effect and costs no paint time.
  const reveal = (node: ReactNode) => (isFirstGroup ? node : <ScrollReveal>{node}</ScrollReveal>);

  switch (first.kind) {
    // Consecutive heroes arrive here as one group and become a carousel —
    // see groupSections() in lib/data/homepage-sections.ts.
    case "hero":
      return reveal(
        <Hero
          slides={group}
          storeName={storeName}
          isFirstSection={isFirstGroup}
          headingTag={isFirstHero ? "h1" : "h2"}
          offerCategories={offerCategories}
        />
      );

    case "promo":
      return reveal(<EditorialBanner blocks={group} />);

    case "category_grid":
      return (
        <CategoryGrid
          categories={pickCategories(categories, first.config.categorySlugs)}
          heading={first.heading ?? undefined}
        />
      );

    case "showcase":
      return reveal(
        <Suspense fallback={<ShowcasePlaceholder />}>
          <ShowcaseSection section={first} categories={categories} number={showcaseNumber} eager={isFirstGroup} />
        </Suspense>
      );

    case "product_rail":
      return (
        <Suspense fallback={<ProductRailSkeleton title={first.heading ?? ""} size="large" />}>
          <RailSection section={first} />
        </Suspense>
      );

    case "content":
      return <ContentSection section={first} />;

    // Content for these two is CMS-editable, with no migration needed: the
    // guarantee tiles live in the section's existing `config` jsonb and the
    // newsletter reuses its own eyebrow/heading/body/cta columns.
    case "trust":
      return <TrustStrip section={first} />;

    case "newsletter":
      return <Newsletter section={first} />;
  }
}
