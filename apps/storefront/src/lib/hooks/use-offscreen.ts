import { useEffect, useState, type RefObject } from "react";

const MOSTLY_VISIBLE = 0.75;

/**
 * True while most of the element is outside the visible part of the page,
 * above or below: a button with only its top edge showing is not usable, so
 * it counts as off screen. False until the first measurement, so nothing flashes on load.
 * For the phone bars that repeat a page's main button (StickyBuyBar,
 * StickyCheckoutBar).
 */
export function useOffscreen(ref: RefObject<HTMLElement | null>): boolean {
  const [offscreen, setOffscreen] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The top margin is the sticky header: a button behind it is not visible.
    const observer = new IntersectionObserver(([entry]) => setOffscreen(entry.intersectionRatio < MOSTLY_VISIBLE), {
      threshold: MOSTLY_VISIBLE,
      rootMargin: "-72px 0px 0px 0px",
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return offscreen;
}
