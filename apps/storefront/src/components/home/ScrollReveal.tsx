"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Subtle fade + slide-up reveal for the homepage Hero, Promo (Editorial-
 * Banner) and Editorial Showcase sections only — not a general-purpose primitive, so it stays this
 * small and un-abstracted on purpose. A plain wrapper rather than a change
 * to Hero/EditorialBanner themselves, so those stay server components and
 * every other homepage section (products, categories, guarantees,
 * newsletter, footer) is never touched by this.
 *
 * A section starts appearing the moment its first pixel enters the screen,
 * and then stays (owner, 2026-12-28). It used to wait until 20% of the
 * section was on screen and to hide again below that. That was fine for a
 * banner, but the ten-product showcase is ~2700 px tall on a phone: 540 px
 * of blank white before anything appeared, and again on the way back up.
 *
 * The transition itself is the `.scroll-reveal` rules in app/globals.css
 * (none under prefers-reduced-motion); this only flips `data-reveal`, so a
 * scroll never re-renders React. Only opacity/transform change —
 * compositor-only, so this can't introduce layout shift.
 *
 * The server HTML is never hidden (PERF-001). The hidden state is only ever
 * set in the browser, and only for a section still below the screen when the
 * page loads — nobody can see it disappear. A section already on screen, or
 * above it (Back to a scrolled page), simply stays visible.
 * HomepageSectionGroup still doesn't wrap the section that opens the page.
 */
export function ScrollReveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting || entry.boundingClientRect.top < 0) {
        // Already waiting off-screen: fade in. Otherwise it was never hidden.
        if (el.dataset.reveal) el.dataset.reveal = "shown";
        observer.disconnect();
      } else {
        el.dataset.reveal = "hidden";
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="scroll-reveal">
      {children}
    </div>
  );
}
