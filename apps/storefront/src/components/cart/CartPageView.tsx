"use client";

import { useEffect, useRef } from "react";
import Link from "@/components/ui/Link";
import { ContinueShoppingLink } from "@/components/layout/ContinueShoppingLink";
import type { Cart } from "@/lib/types";
import { useCartController } from "@/lib/hooks/use-cart-controller";
import { getCartAction } from "@/lib/actions/cart";
import { displayedCart } from "@/lib/cart-snapshot";
import { CartLineItemRow } from "@/components/cart/CartLineItemRow";
import { CartLineItemTableRow } from "@/components/cart/CartLineItemTableRow";
import { CartTableHeader } from "@/components/cart/CartTableHeader";
import { CouponForm } from "@/components/cart/CouponForm";
import { FreeShippingProgress } from "@/components/cart/FreeShippingProgress";
import { NoCourierNote } from "@/components/cart/NoCourierNote";
import { CartTotals, displayedTotal } from "@/components/cart/CartTotals";
import { StickyCheckoutBar } from "@/components/cart/StickyCheckoutBar";
import { formatPrice } from "@/lib/format";
import { EmptyCartState } from "@/components/cart/EmptyCartState";
import { isLineItemOverstocked } from "@/lib/stock";
import type { StockInquiryContact } from "@/lib/whatsapp";

// Desktop (lg+): a true 5-column table, header included (CartTableHeader +
// CartLineItemTableRow). Below lg: the labeled-card layout (CartLineItemRow)
// — a purpose-built mobile layout, not the desktop table squeezed narrower.
// Both variants render from the same `cart.items` so they can never drift
// out of sync with each other; only one is ever visible at a given width.
export function CartPageView({
  initialCart,
  cartMessage,
  freeShippingThresholdCents,
  stockInquiry,
}: {
  initialCart: Cart;
  cartMessage: string | null;
  freeShippingThresholdCents: number | null;
  stockInquiry: StockInquiryContact;
}) {
  const controller = useCartController();
  const { receiveCart } = controller;
  const checkoutButtonRef = useRef<HTMLDivElement>(null);
  // This page's server render is one more snapshot of the shared cart. On a
  // normal visit it's the freshest there is; on a Back/Forward visit Next
  // restores this page from its router cache with the cart it had back then,
  // and "newest wins" makes that copy lose to what the shopper did since.
  const cart = displayedCart(controller.cart, initialCart);
  useEffect(() => {
    receiveCart(initialCart);
    // Plus one background read, for a change made in another tab or device.
    getCartAction().then(receiveCart);
  }, [initialCart, receiveCart]);

  if (cart.items.length === 0) {
    return <EmptyCartState />;
  }

  const rowProps = (itemId: string) => ({
    pending: controller.pendingLineId === itemId,
    error: controller.errorLineId === itemId ? (controller.error ?? undefined) : undefined,
    stockInquiry,
  });

  // Blocks proceeding to checkout while a stale line (stock reduced after
  // it was added) still exceeds what's actually in stock — the per-line
  // StockInquiryNotice above already explains why and offers WhatsApp/Call.
  const hasOverstockedItem = cart.items.some(isLineItemOverstocked);

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_380px]">
      {/* min-w-0 is load-bearing: a CSS grid item's automatic min-width is
          its content's min-content size unless overridden, so without this
          the table's min-w-max below would bubble up and force the whole
          1fr track — and therefore the entire page — wider than the
          viewport instead of being contained by overflow-x-auto. */}
      <div className="min-w-0">
        {/* Header and rows share one horizontal-scroll container so they can
            never drift out of alignment — see cart-table-grid.ts for why a
            scroll fallback (rather than letting the ΠΡΟΪΟΝ column collapse)
            is the correct fix here. */}
        <div className="overflow-x-auto">
          <CartTableHeader />
          <div className="divide-y divide-border">
            {cart.items.map((item) => (
              <CartLineItemTableRow
                key={item.id}
                item={item}
                {...rowProps(item.id)}
                onQuantityChange={(q) => controller.updateQuantity(item.id, q, item)}
                onRemove={() => controller.removeItem(item.id)}
              />
            ))}
          </div>
        </div>
        <div className="divide-y divide-border lg:hidden">
          {cart.items.map((item) => (
            <CartLineItemRow
              key={item.id}
              item={item}
              {...rowProps(item.id)}
              onQuantityChange={(q) => controller.updateQuantity(item.id, q, item)}
              onRemove={() => controller.removeItem(item.id)}
            />
          ))}
        </div>
      </div>

      <aside className="flex h-fit flex-col gap-4 rounded-md border border-border p-5 lg:sticky lg:top-24">
        {cartMessage && <p className="text-xs text-ink-muted">{cartMessage}</p>}
        <FreeShippingProgress
          subtotalEur={cart.subtotal.amount - cart.discountTotal.amount}
          // A courier won't carry some products (0045), so the nationwide
          // courier threshold means nothing to a cart holding one.
          thresholdCents={cart.items.some((i) => i.noCourier) ? null : freeShippingThresholdCents}
        />
        <NoCourierNote items={cart.items} />

        <CouponForm
          promotions={cart.promotions}
          discountTotal={cart.discountTotal}
          pending={controller.couponPending}
          onApply={controller.applyCoupon}
          onRemove={controller.removeCoupon}
        />

        <CartTotals cart={cart} />

        {hasOverstockedItem ? (
          <div className="flex flex-col gap-1.5">
            <span
              aria-disabled="true"
              className="cursor-not-allowed rounded-sm bg-ink/50 px-6 py-3.5 text-center text-sm font-medium tracking-wide text-white/80"
            >
              ΟΛΟΚΛΗΡΩΣΗ ΑΓΟΡΑΣ
            </span>
            <p className="text-center text-xs text-ink-muted">
              Διόρθωσε την ποσότητα στο καλάθι για να συνεχίσεις στην ολοκλήρωση παραγγελίας.
            </p>
          </div>
        ) : (
          <div ref={checkoutButtonRef}>
            <Link
              href="/checkout"
              className="block rounded-sm bg-ink px-6 py-3.5 text-center text-sm font-medium tracking-wide text-white transition-colors hover:bg-accent"
            >
              ΟΛΟΚΛΗΡΩΣΗ ΑΓΟΡΑΣ
            </Link>
          </div>
        )}
        <ContinueShoppingLink className="text-center text-sm text-ink-muted hover:text-ink hover:underline" />
      </aside>

      {/* Not while a line is over the stock: checkout is blocked then, and
          the reason is on that line. */}
      {!hasOverstockedItem && (
        <StickyCheckoutBar
          buttonRef={checkoutButtonRef}
          total={formatPrice(displayedTotal(cart))}
          itemCount={cart.itemCount}
        />
      )}
    </div>
  );
}
