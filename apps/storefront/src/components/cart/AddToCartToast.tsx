"use client";

import { useCartUI } from "@/components/cart/CartUIProvider";
import { LineColour } from "@/components/cart/LineColour";
import { CloseIcon } from "@/components/ui/Icons";
import { ProductImage } from "@/components/ui/ProductImage";
import { formatPrice } from "@/lib/format";
import { formatMetres } from "@/lib/length";

// Anchored under the header on desktop (docks near the cart icon it just
// updated), anchored to the bottom safe area on mobile (the header is
// frequently scrolled out of view on a mobile PDP, and it's already where
// a thumb is) — see CART_UX_SPEC.md §2. Never opens the drawer itself;
// "Προβολή καλαθιού" is an opt-in action, not automatic.
//
// Shows what was added (photo, name, colour, amount, price) and the cart's
// new total (owner, 2026-12-28): the earlier one-line version didn't say
// which product went in and was easy to miss, white on a white page.
export function AddToCartToast() {
  const { toast, cart, dismissToast, openDrawer } = useCartUI();

  if (!toast) return null;

  // Missing only if the line was removed meanwhile (another tab); the plain
  // confirmation still stands then.
  const line = cart?.items.find((i) => i.variantId === toast.variantId);
  // What this tap added, not the line's whole quantity.
  const amount = line?.length
    ? formatMetres(toast.quantity, line.length.stepCm)
    : toast.quantity > 1
      ? `${toast.quantity} τεμ.`
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-[calc(1rem+var(--buy-bar-space,0px))] z-50 flex flex-col gap-3 rounded-md border border-border bg-bg p-4 shadow-xl md:inset-x-auto md:bottom-auto md:right-6 md:top-[calc(var(--header-height)+0.75rem)] md:w-96"
    >
      <div className="flex gap-3">
        {line && (
          <div className="w-16 shrink-0">
            <ProductImage imageUrl={line.imageUrl} label={line.title} tone={line.placeholderTone} sizes="80px" />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4 shrink-0" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Προστέθηκε στο καλάθι
          </p>
          {line && (
            <>
              <p className="line-clamp-2 text-sm text-ink">{line.title}</p>
              <LineColour colour={line.colour} />
              <p className="text-sm tabular-nums">
                {amount && <span className="text-ink-muted">{amount} · </span>}
                <span className="font-semibold text-ink">
                  {formatPrice({
                    ...line.unitPrice,
                    amount: (Math.round(line.unitPrice.amount * 100) * toast.quantity) / 100,
                  })}
                </span>
              </p>
            </>
          )}
        </div>
        <button
          type="button"
          className="-mr-2 -mt-2 shrink-0 self-start p-2.5 text-ink-muted hover:text-ink"
          aria-label="Κλείσιμο ειδοποίησης"
          onClick={dismissToast}
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {cart && cart.itemCount > 0 && (
        <p className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-sm text-ink-muted">
          <span>Σύνολο καλαθιού ({cart.itemCount})</span>
          {/* Before shipping, the same figure the drawer shows. */}
          <span className="font-semibold text-ink tabular-nums">
            {formatPrice({ ...cart.total, amount: cart.subtotal.amount - cart.discountTotal.amount })}
          </span>
        </p>
      )}

      <button
        type="button"
        className="w-full rounded-sm bg-ink px-6 py-3 text-center text-sm font-medium text-white transition-colors hover:bg-accent"
        onClick={openDrawer}
      >
        Προβολή καλαθιού
      </button>
    </div>
  );
}
