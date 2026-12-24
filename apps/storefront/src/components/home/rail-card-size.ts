// Card widths for ProductRail and its Suspense skeleton, kept in one plain
// module because ProductRail is a client component: a server component
// importing a constant from a "use client" file gets a client reference, not
// the string.
//
//   - default: product page, cart and Recently Viewed rails — two cards and a
//     peek on phones, five and a peek on desktop.
//   - large: the homepage rails — bigger photos on tablet and desktop (four
//     and a peek). On phones two cards and a peek (owner, 2026-12-24; it was
//     one card at 75%): shoppers compare two products at once and swipe half
//     as far. 43% rather than the default's 45%, which leaves only ~2px of
//     the third card on a 375px phone. Long titles take three lines there.
export type RailCardSize = "default" | "large";

export const RAIL_CARD_WIDTH: Record<RailCardSize, string> = {
  default: "w-[45%] sm:w-[31%] md:w-[23%] lg:w-[18.5%]",
  large: "w-[43%] sm:w-[45%] md:w-[31%] lg:w-[23%]",
};

// Mirrors RAIL_CARD_WIDTH, the same way ProductCard's own default `sizes`
// mirrors its 2/3/4-column grid fractions — not a guess. A rail card is
// narrower than a grid column at every breakpoint, so requesting the grid's
// sizes here would fetch a larger image than the rail ever displays.
export const RAIL_CARD_SIZES: Record<RailCardSize, string> = {
  default: "(min-width: 1024px) 18.5vw, (min-width: 768px) 23vw, (min-width: 640px) 31vw, 45vw",
  large: "(min-width: 1024px) 23vw, (min-width: 768px) 31vw, (min-width: 640px) 45vw, 43vw",
};
