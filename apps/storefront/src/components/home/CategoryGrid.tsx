import Link from "@/components/ui/Link";
import Image from "next/image";
import type { NavCategory } from "@/lib/types";
import { PlaceholderTile } from "@/components/ui/PlaceholderTile";
import { HorizontalScroller } from "@/components/ui/HorizontalScroller";
import { AfterPageLoad } from "@/components/ui/AfterPageLoad";
import { publicImageUrl } from "@/lib/storage/urls";

const TONES = ["clay", "sage", "stone", "linen"] as const;

// One row at every screen size, never a wrapping grid. A fixed grid left a
// single category stranded on its own row whenever the count didn't divide
// evenly — 7 categories did that at all three sizes (2, 3 and 6 columns),
// and on phones the grid ran taller than a whole screen. The count is set in
// the admin, so any fixed column count would break again for some number.
//
// Widths per breakpoint — from sm up the same as the homepage product rails
// (RAIL_CARD_WIDTH.large), so both rows show photos at one large size:
//   - phones 46%: two cards and a cut-off third at the screen edge, so more
//     of the shop shows at once and a swipe is the obvious next move (owner,
//     2026-12-24; it was one card at 75%). A little wider than the product
//     rails' 43% so the names fit one line;
//   - sm 45%, md 31% and lg 23%: the same peek, with two, three and four
//     cards visible; anything further sits behind the arrow.
const CARD_WIDTH = "w-[46%] flex-none snap-start sm:w-[45%] md:w-[31%] lg:w-[23%]";

// Below lg the track runs full-bleed, so the peeking card is cut off by the
// screen edge rather than by the page padding: the negative margin cancels
// container-shell's padding-inline (1.25rem, then 2rem from md) and the
// matching padding + scroll-padding keep the first card and every snapped
// card aligned with the heading above. At lg the row sits inside the
// container like the rest of the page, with the arrows on its edges.
const TRACK_BLEED = "!gap-3 sm:!gap-4 -mx-5 px-5 scroll-px-5 md:-mx-8 md:px-8 md:scroll-px-8 lg:mx-0 lg:px-0 lg:scroll-px-0";

// Mirrors CARD_WIDTH, so the browser never downloads a larger image than the
// card displays.
const CARD_SIZES = "(min-width: 1024px) 23vw, (min-width: 768px) 31vw, (min-width: 640px) 45vw, 46vw";

export function CategoryGrid({
  categories,
  heading = "Ψώνισε κατά κατηγορία",
}: {
  categories: NavCategory[];
  heading?: string;
}) {
  if (categories.length === 0) return null;

  return (
    <section className="container-shell mt-16 md:mt-24">
      <h2 className="text-2xl text-ink md:text-3xl">{heading}</h2>
      <div className="mt-6">
        <HorizontalScroller
          label={`${heading} — κύλιση με το πληκτρολόγιο ή αφή`}
          previousLabel={`${heading} — προηγούμενες κατηγορίες`}
          nextLabel={`${heading} — επόμενες κατηγορίες`}
          className={TRACK_BLEED}
        >
          {categories.map((cat, i) => {
            // The category owns its image (Category Management → Εικόνα);
            // this grid never lets an admin pick a second image for the same
            // tile — replacing it in one place updates every Category Grid
            // that shows this category, on the next cache revalidation.
            const imageUrl = publicImageUrl(cat.imagePath);
            return (
              <Link key={cat.handle} href={`/${cat.handle}`} className={`group relative block ${CARD_WIDTH}`}>
                {imageUrl ? (
                  <div className="relative aspect-square w-full overflow-hidden rounded-md">
                    {/* Below the full-height Hero — waits for the first
                        screen (AfterPageLoad). */}
                    <AfterPageLoad placeholderClassName="absolute inset-0">
                      <Image
                        src={imageUrl}
                        alt={cat.name}
                        fill
                        sizes={CARD_SIZES}
                        className="object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02]"
                      />
                    </AfterPageLoad>
                  </div>
                ) : (
                  <PlaceholderTile
                    label={cat.name}
                    tone={TONES[i % TONES.length]}
                    className="transition-transform duration-200 ease-out group-hover:scale-[1.02]"
                  />
                )}
                {/* Centred and large (owner, 2026-10-16). On the phone's
                    ~140px cards the panel is a slim strip, one line for
                    most names; the longest take two rather than smaller
                    type (owner: they must stay readable), so it hides little of the photo
                    (owner, 2026-12-24; the name under the photo was tried
                    and turned down); text-balance splits
                    a long name like «ΕΡΓΑΛΕΙΑ - ΗΛΕΚΤΡΟΛΟΓΙΚΑ» into two even
                    lines. On a photo the name sits on a frosted-glass panel
                    (owner, 2026-10-16): the blur plus a light dark tint keeps
                    white text readable on bright photos too. The patterned
                    placeholder is light and already legible in ink, so it
                    gets no panel. */}
                <span
                  className={`absolute text-balance text-center text-[min(4vw,1.25rem)] font-semibold leading-[1.2] sm:text-xl sm:leading-tight sm:tracking-wide md:text-2xl md:leading-tight ${
                    imageUrl
                      ? "inset-x-1 bottom-1 rounded-sm border border-white/30 bg-ink/25 px-0.5 py-1 text-white shadow-lg backdrop-blur-md backdrop-saturate-150 [text-shadow:0_1px_2px_rgb(0_0_0/0.3)] sm:inset-x-3 sm:bottom-3 sm:rounded-md sm:px-3 sm:py-3 md:inset-x-4 md:bottom-4"
                      : "inset-x-0 bottom-0 p-2 text-ink sm:p-4 md:p-5"
                  }`}
                >
                  {cat.name}
                </span>
              </Link>
            );
          })}
        </HorizontalScroller>
      </div>
    </section>
  );
}
