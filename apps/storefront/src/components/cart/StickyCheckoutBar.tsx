"use client";

import type { RefObject } from "react";
import Link from "@/components/ui/Link";
import { useOffscreen } from "@/lib/hooks/use-offscreen";

/**
 * Phones only: the cart's total and «Ολοκλήρωση αγοράς» pinned to the bottom
 * while the real button in the summary is off screen — with two or three
 * products it is well below the first screen. Same look, place and rules as
 * the product page's StickyBuyBar; `data-buy-bar` is what gives the footer
 * and the "added to cart" notice their room (globals.css).
 */
export function StickyCheckoutBar({
  buttonRef,
  total,
  itemCount,
}: {
  buttonRef: RefObject<HTMLElement | null>;
  total: string;
  itemCount: number;
}) {
  const shown = useOffscreen(buttonRef);

  return (
    <div
      data-buy-bar={shown ? "shown" : "hidden"}
      inert={!shown}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg px-5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] pt-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] transition-transform duration-200 ease-out motion-reduce:transition-none md:hidden ${
        shown ? "translate-y-0" : "translate-y-[110%]"
      }`}
    >
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-ink-muted">
            Σύνολο · {itemCount} {itemCount === 1 ? "προϊόν" : "προϊόντα"}
          </p>
          <p className="mt-0.5 truncate text-base font-semibold tabular-nums text-ink">{total}</p>
        </div>
        <Link
          href="/checkout"
          className="shrink-0 rounded-sm bg-ink px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-accent"
        >
          Ολοκλήρωση αγοράς
        </Link>
      </div>
    </div>
  );
}
