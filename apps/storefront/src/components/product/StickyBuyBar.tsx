"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Phones only: price and «Προσθήκη στο καλάθι» pinned to the bottom of the
 * product page while the page's real button is off screen, above or below.
 * It slides away as soon as the real one is visible, so the two never show
 * together. From md up the button sits beside the photo and needs no copy.
 *
 * Holds no cart logic: AddToCartButton passes what a tap would add (colour,
 * quantity or length included) and its own handler. When nothing can be
 * added yet (no variant picked, quantity over the stock) the bar's button
 * scrolls to the real controls, where the reason is shown.
 *
 * z-40: under the cookie banner, the drawers and the added-to-cart notice.
 */
export function StickyBuyBar({
  buttonRef,
  title,
  price,
  compareAtPrice,
  detail,
  canAdd,
  isPending,
  error,
  onAdd,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  title: string;
  price: string | null;
  compareAtPrice: string | null;
  detail: string;
  canAdd: boolean;
  isPending: boolean;
  error: string | null;
  onAdd: () => void;
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    // The top margin is the sticky header: a button behind it is not visible.
    const observer = new IntersectionObserver(([entry]) => setShown(!entry.isIntersecting), {
      rootMargin: "-72px 0px 0px 0px",
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, [buttonRef]);

  function scrollToControls() {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    buttonRef.current?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  }

  return (
    <div
      data-buy-bar={shown ? "shown" : "hidden"}
      inert={!shown}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg px-5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] pt-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] transition-transform duration-200 ease-out motion-reduce:transition-none md:hidden ${
        shown ? "translate-y-0" : "translate-y-[110%]"
      }`}
    >
      {error && <p className="mb-2 text-xs text-danger">{error}</p>}
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-ink-muted">{title}</p>
          <p className="mt-0.5 flex items-baseline gap-2 truncate">
            {price && <span className="text-base font-semibold tabular-nums text-ink">{price}</span>}
            {compareAtPrice && (
              <span className="text-xs text-ink-muted line-through">
                <span className="sr-only">Αρχική τιμή: </span>
                {compareAtPrice}
              </span>
            )}
            {detail && <span className="truncate text-xs text-ink-muted">{detail}</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={canAdd ? onAdd : scrollToControls}
          disabled={isPending}
          className="shrink-0 rounded-sm bg-ink px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-accent disabled:opacity-60"
        >
          {isPending ? "Προσθήκη…" : canAdd ? "Προσθήκη στο καλάθι" : "Επιλογές"}
        </button>
      </div>
    </div>
  );
}
