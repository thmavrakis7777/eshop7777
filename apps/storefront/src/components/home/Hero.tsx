import Link from "@/components/ui/Link";
import type { HomepageSection } from "@/lib/content-types";
import { HeroCarousel } from "@/components/home/HeroCarousel";
import { HorizontalScroller } from "@/components/ui/HorizontalScroller";
import { ArrowRightIcon } from "@/components/ui/Icons";
import { AfterPageLoad } from "@/components/ui/AfterPageLoad";
import { AvifSource, WithAvif } from "@/components/ui/AvifSource";

const DIAGONAL_PATTERN = {
  backgroundImage:
    "linear-gradient(135deg, #e9d9cf 25%, transparent 25%), linear-gradient(315deg, #e9d9cf 25%, transparent 25%)",
  backgroundSize: "22px 22px",
  opacity: 0.6,
} as const;

const DEFAULT_HERO: HomepageSection = {
  id: "default",
  kind: "hero",
  eyebrow: "Νέα Συλλογή",
  heading: "Το σπίτι σας, αναβαθμισμένο.",
  body: "Ποιοτικά είδη κουζίνας, μπάνιου και οργάνωσης — σχεδιασμένα να διαρκούν χρόνια, όχι σεζόν.",
  ctaLabel: "Ανακαλύψτε τη συλλογή",
  ctaHref: "/kouzina",
  imageUrl: null,
  tabletImageUrl: null,
  mobileImageUrl: null,
  imageAlt: null,
  config: {},
};

// content is always a real, whole object — either the store's own default
// (DEFAULT_HERO, used when there are zero admin-published slides) or a
// real admin slide. Never mix fields from the two: a real slide that
// leaves one field blank must render that piece as absent, not silently
// substitute the *other* slide's/default's text — that was a real bug
// caught live in verification (a second slide's blank eyebrow rendered
// the default "Νέα Συλλογή" instead of nothing, via a per-field `??`
// fallback that made sense for "no admin content exists at all" but not
// for "this one real field is blank"). Same whole-object-fallback pattern
// as EditorialBanner's DEFAULT_BLOCK.
// `headingTag` is "h1" only for the page's first Hero's first slide — a page
// must have exactly one real <h1>. A later Hero (e.g. «ΠΡΟΣΦΟΡΕΣ») is a
// section of the page, so its heading is an <h2>. HeroCarousel mounts every
// slide simultaneously (CSS scroll-snap, not a single-active-slide
// carousel), so slide 2+ renders its heading as a visually identical <p>
// instead, or the carousel would put a second (or third, or fourth) heading
// of that level on the page the moment an admin publishes more than one
// slide. h1 and h2 share one base style (globals.css), so the tag never
// changes how a heading looks.
export type HeroHeadingTag = "h1" | "h2" | "p";

/** A main category with products on offer now, linking to just those. */
export type OfferCategoryLink = { name: string; href: string };

export function HeroSlide({
  content,
  headingTag = "h1",
  storeName,
  isFirstSection = false,
  isLcp = false,
  offerCategories = [],
}: {
  content: HomepageSection;
  headingTag?: HeroHeadingTag;
  // Only ever rendered as the sr-only fallback <h1> when a slide has no
  // heading of its own — the page still needs exactly one real h1.
  storeName: string;
  // True only for the homepage's very first Hero group (see Hero() below) —
  // gives it the full-viewport-below-header treatment at every breakpoint.
  // Any other Hero an admin adds further down the page keeps the plain
  // 26rem/32rem box, unaffected.
  isFirstSection?: boolean;
  // True only for the first slide of the page's first Hero: the one image
  // that can be the Largest Contentful Paint. Every slide used to load
  // eagerly at fetchPriority="high", so a second Hero far below the fold
  // (and carousel slides 2+) downloaded on page load and competed with the
  // real LCP image (Speed audit SPD-11, measured: a 93 KB «ΠΡΟΣΦΟΡΕΣ» hero).
  isLcp?: boolean;
  // Shown under the button of the «ΠΡΟΣΦΟΡΕΣ» banner only (a banner further
  // down the page whose button leads to /prosfores).
  offerCategories?: OfferCategoryLink[];
}) {
  const { eyebrow, heading, body, ctaLabel, ctaHref, imageUrl, mobileImageUrl, imageAlt } = content;
  // Lazy works for carousel slides too: they sit off-screen to the side in
  // a scroll container, and the browser loads them as they're scrolled near.
  const loadingProps = isLcp
    ? ({ fetchPriority: "high" } as const)
    : ({ loading: "lazy", decoding: "async" } as const);
  const HeadingTag = headingTag;
  // The opening Hero's light look (owner, 2026-12-31): dark copy straight on
  // the photo with no dark scrims — on the desktop photo's empty left side,
  // on the phone photo's empty top. Needs both photos, made for it.
  const light = isFirstSection && Boolean(imageUrl && mobileImageUrl) && content.config?.look === "light";
  // Optional by design: the same banner can be a plain image with no button.
  const showButton = content.config?.showButton !== false && Boolean(ctaLabel && ctaHref);
  // The full-screen first Hero puts tablets (768–1023px) in the same tall,
  // narrow box mobile gets, not the ~32rem box the desktop image was cropped
  // for — so a set mobile image should cover tablet too here, not hand off
  // to the wide desktop shot a whole breakpoint early.
  const mobileBreakpoint = isFirstSection ? "(min-width: 1024px)" : "(min-width: 768px)";
  // A Hero further down the page (e.g. «ΠΡΟΣΦΟΡΕΣ»), owner's requests
  // 2026-12-20 — the full-screen first Hero is untouched:
  // - Phones (< 768px): stacked — the photo on top at full brightness, the
  //   copy below on its own dark panel; the body line is dropped there.
  // - md and up: the photo at full brightness behind dark copy (no dark
  //   scrim), on a soft light patch so it reads on any photo; such banners
  //   are made with a light, empty left side for the copy. From lg the box
  //   takes the desktop photo's own 8:3 shape (1920×720 / 2048×768), so the
  //   whole photo shows instead of a fixed-height crop that zoomed in on
  //   wide screens.
  const stacked = !isFirstSection && Boolean(imageUrl);
  // Each image's AVIF, when the upload pipeline made one, goes right before
  // its WebP (AvifSource) — fetchPriority on the <img> carries over to
  // whichever source the browser picks.
  const photo = !imageUrl ? null : mobileImageUrl ? (
    <picture>
      <AvifSource media={mobileBreakpoint} src={imageUrl} />
      <source media={mobileBreakpoint} srcSet={imageUrl} />
      <AvifSource src={mobileImageUrl} />
      <img
        src={mobileImageUrl}
        alt={imageAlt ?? ""}
        className="absolute inset-0 h-full w-full object-cover"
        // Eager + high priority only when this is the page's LCP image.
        {...loadingProps}
      />
    </picture>
  ) : (
    <WithAvif src={imageUrl}>
      <img src={imageUrl} alt={imageAlt ?? ""} className="absolute inset-0 h-full w-full object-cover" {...loadingProps} />
    </WithAvif>
  );

  return (
    <div
      data-hero-look={light ? "light" : undefined}
      className={`relative flex flex-col overflow-hidden md:p-14 ${light ? "[&_img]:object-[50%_20%] md:[&_img]:object-[50%_70%] lg:[&_img]:object-[50%_20%] lg:justify-center" : "justify-end"} ${
        isFirstSection
          ? `hero-viewport-fill bg-surface-strong p-8 ${light ? "pt-[calc(var(--header-height)+1.25rem)] md:pt-[calc(var(--header-height)+2.5rem)] lg:pt-[var(--header-height)]" : ""}`
          : stacked
            ? "bg-ink md:min-h-[32rem] md:bg-surface-strong lg:aspect-[8/3] lg:min-h-[24rem]"
            : "min-h-[26rem] bg-surface-strong p-8 md:min-h-[32rem]"
      }`}
    >
      {/* A real <img> rather than a CSS background-image: the latter is an
          inline `style="background-image:url(...)"` attribute, which a
          strict CSP without 'unsafe-inline' on style-src-elem blocks —
          confirmed live the moment a real image was first set here (never
          triggered before, since imageUrl was null on every production
          deploy until now). <picture>/<source> covers the art-directed
          two-image case; a plain <img> covers one image the same way.
          Every Hero but the LCP one waits for the first screen to finish
          loading (AfterPageLoad) — lazy alone still started the «ΠΡΟΣΦΟΡΕΣ»
          Hero's 94 KB alongside the opening photo on phones. */}
      {photo &&
        (stacked ? (
          // In the flow (a square box) on phones, behind the copy from md up.
          <div className="relative aspect-square w-full md:absolute md:inset-0 md:aspect-auto">
            <AfterPageLoad placeholderClassName="absolute inset-0">{photo}</AfterPageLoad>
          </div>
        ) : isLcp ? (
          photo
        ) : (
          <AfterPageLoad placeholderClassName="absolute inset-0">{photo}</AfterPageLoad>
        ))}
      {!imageUrl && <div className="pointer-events-none absolute inset-0" style={DIAGONAL_PATTERN} aria-hidden="true" />}
      {/* Same gradient recipe as the mega-menu promo tile (Header.tsx) — text
          sits at the bottom of this box, so a bottom-heavy scrim guarantees
          contrast regardless of what an admin uploads, rather than relying
          on them picking a suitably dark photo. Only applied when there's a
          photo behind the text; the diagonal-pattern fallback above is
          already light and legible with dark text on its own. */}
      {imageUrl && (
        <div
          className={`pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/10 to-transparent ${
            stacked || light ? "hidden" : ""
          }`}
          aria-hidden="true"
        />
      )}
      {/* Only the page's very first Hero has the header floating transparently
          over it (see Hero() below) — that overlaid logo/nav needs its own
          contrast independent of whatever this slide's own image looks like
          at the very top, which the bottom-heavy gradient above doesn't
          cover. Renders regardless of imageUrl so the diagonal-pattern
          fallback (no image configured yet) still gives the overlaid header
          text something dark enough to read against.
          Sized off --header-height (measured live by Header.tsx), not a fixed
          height: on desktop the category nav can wrap to a second row, which
          a fixed h-36 left sitting on the bare photo. The shade holds dark
          across the header's own two thirds and fades out over the
          remaining third below it, so the rest of the photo is untouched. */}
      {isFirstSection && (
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 h-[calc(var(--header-height)*1.5)] bg-gradient-to-b from-ink/75 via-ink/60 via-60% to-transparent ${
            light ? "hidden" : ""
          }`}
          aria-hidden="true"
        />
      )}
      {/* A soft dark patch right behind the text block (blurred, so it has
          no edge): the bottom scrim alone can't promise legible text on a
          photo the owner picks, because in a short box the text climbs onto
          whatever is light in the middle of the picture. Measured: the
          opening Hero's eyebrow 2.6–3.1:1 and heading down to 2.1:1 at
          1024–1920 px; the «ΠΡΟΣΦΟΡΕΣ» Hero (a bright kitchen counter, in a
          390×416 box on phones) 1.6–3.1:1 on phones and tablets. With the
          patch every line of both passes WCAG at 360–1920 px (5.2:1 and up).
          It reaches 4rem above the text, not 3: the small eyebrow sits at
          the top, where a blurred edge is already fading. The rest of the
          photo stays as it is. `isolate` keeps the -z-10 patch above the
          photo and behind the text. */}
      <div
        className={`relative max-w-xl ${
          stacked
            ? // Phones: its own dark panel under the photo, so no patch.
              // md+: a soft light patch behind the dark copy.
              "px-6 pb-8 pt-7 md:isolate md:p-0 md:before:pointer-events-none md:before:absolute md:before:-inset-x-16 md:before:-top-16 md:before:-bottom-12 md:before:-z-10 md:before:rounded-3xl md:before:bg-white/45 md:before:blur-2xl"
            : imageUrl && !light
              ? "isolate before:pointer-events-none before:absolute before:-inset-x-16 before:-top-16 before:-bottom-12 before:-z-10 before:rounded-3xl before:bg-ink/60 before:blur-2xl"
              : ""
        }`}
      >
        {eyebrow && (
          <p className={`text-xs font-medium uppercase tracking-[0.15em] ${stacked ? "text-white/90 md:text-ink" : light ? "text-ink" : imageUrl ? "text-white/90" : "text-accent"}`}>
            {eyebrow}
          </p>
        )}
        {heading ? (
          <HeadingTag className={`mt-3 text-[clamp(1.875rem,1.4rem+2.2vw,3.75rem)] font-semibold ${stacked ? "text-white md:text-ink" : imageUrl && !light ? "text-white" : "text-ink"} ${light ? "whitespace-pre-line leading-[1.12] lg:text-[clamp(2rem,3.6vw,4.25rem)]" : ""}`}>
            {/* The light look breaks the line after the first comma. */}
            {light ? heading.replace(", ", ",\n") : heading}
          </HeadingTag>
        ) : (
          headingTag === "h1" && <h1 className="sr-only">{storeName}</h1>
        )}
        {body && (
          <p
            className={`mt-4 max-w-md text-[clamp(1rem,0.95rem+0.3vw,1.125rem)] ${stacked ? "text-ink/80" : light ? "text-ink" : imageUrl ? "text-white/90" : "text-ink-muted"} ${
              stacked ? "hidden md:block" : light ? "lg:max-w-[min(24rem,29vw)]" : ""
            }`}
          >
            {body}
          </p>
        )}
        {showButton && (
          <Link
            href={ctaHref!}
            className={`inline-flex items-center py-3 text-sm sm:text-base font-semibold transition-colors ${
              stacked
                ? // On the dark phone panel the button turns light to stand out.
                  "mt-6 rounded-sm bg-white px-6 text-ink hover:bg-accent hover:text-white md:mt-8 md:bg-ink md:text-white"
                : light
                  ? "mt-5 gap-3 rounded-full bg-[#4f5a38] px-7 text-white hover:bg-[#3d472b] lg:mt-8 lg:px-8"
                  : "mt-8 rounded-sm bg-ink px-6 text-white hover:bg-accent"
            }`}
          >
            {ctaLabel}
            {light && <ArrowRightIcon className="h-5 w-5" />}
          </Link>
        )}
        {stacked && showButton && ctaHref === "/prosfores" && offerCategories.length > 1 && (
          <nav aria-label="Προσφορές ανά κατηγορία" className="mt-5">
            {/* Always one row, however many categories are on offer (owner,
                2026-12-24): it swipes on phones, up to the screen edge, and
                gets arrows for a mouse when it doesn't fit. */}
            <HorizontalScroller
              label="Προσφορές ανά κατηγορία, κύλιση με το πληκτρολόγιο ή αφή"
              previousLabel="Προηγούμενες κατηγορίες"
              nextLabel="Επόμενες κατηγορίες"
              className="-mx-6 !gap-2 px-6 scroll-px-6 md:mx-0 md:px-0 md:scroll-px-0"
            >
              {offerCategories.map((c) => (
                <Link
                  key={c.href}
                  href={c.href}
                  className="inline-flex min-h-10 shrink-0 snap-start items-center whitespace-nowrap rounded-sm border border-white/50 px-3.5 text-sm font-medium text-white transition-colors hover:border-accent hover:bg-accent hover:text-white md:border-ink/40 md:bg-white/70 md:text-ink"
                >
                  {c.name}
                </Link>
              ))}
            </HorizontalScroller>
          </nav>
        )}
      </div>
    </div>
  );
}

// Admin-editable via the Homepage admin route (Admin-first platform,
// Phase E) — zero published slides falls back to the store's own default
// copy, one slide renders statically, two or more become a swipeable
// carousel (see HeroCarousel).
export function Hero({
  slides,
  storeName,
  // Set by the two homepage call sites only when this Hero is literally the
  // page's first section — see HomepageSections.tsx and (storefront)/page.tsx.
  // A second Hero an admin adds further down the page never gets this, so it
  // keeps the original fixed-height box instead of also going full-screen.
  isFirstSection = false,
  // "h2" for every Hero after the page's first one — see HeroSlide.
  headingTag = "h1",
  offerCategories,
}: {
  slides: HomepageSection[];
  storeName: string;
  isFirstSection?: boolean;
  headingTag?: "h1" | "h2";
  offerCategories?: OfferCategoryLink[];
}) {
  return (
    // Deliberately not container-shell: the hero is meant to run edge to
    // edge (no ancestor between here and <body> restricts width — see
    // (storefront)/layout.tsx — so simply not opting into the constraint
    // is the whole fix, no 100vw/negative-margin trick needed). The actual
    // heading/body/CTA inside HeroSlide keep their own max-w-xl, so text
    // never stretches just because the section now can.
    //
    // The first Hero pulls itself up by exactly the sticky header's own
    // height (the same --header-height hero-viewport-fill already
    // subtracts, so the two stay in sync automatically) so it renders
    // underneath the header instead of below it — that's what lets the
    // header go transparent over it at the top of the page. The header
    // itself never leaves `sticky`/its normal flow position; this is what
    // makes the hero ride up behind it rather than the other way around.
    <section
      className={isFirstSection ? "mt-[calc(var(--header-height)*-1)]" : "pt-6 md:pt-10"}
    >
      {slides.length >= 2 ? (
        <HeroCarousel slides={slides} storeName={storeName} isFirstSection={isFirstSection} headingTag={headingTag} />
      ) : (
        <HeroSlide
          content={slides[0] ?? DEFAULT_HERO}
          headingTag={headingTag}
          storeName={storeName}
          isFirstSection={isFirstSection}
          isLcp={isFirstSection}
          offerCategories={offerCategories}
        />
      )}
    </section>
  );
}
