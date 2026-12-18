"use client";

import { getConsentSnapshot } from "@/lib/consent-storage";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Centralized Meta Pixel ecommerce event tracking — the one place any
 * component fires a tracking event, so events can't drift out of sync or
 * get duplicated by being wired ad hoc into five different components (the
 * task's own instruction: "do not scatter tracking code").
 *
 * Consent-gated the same way AnalyticsScripts.tsx gates the Pixel init
 * script itself (the `marketing` category — see consent-storage.ts). If
 * consent hasn't been granted, `window.fbq` was never injected in the first
 * place, so every call here is already a safe no-op by construction; the
 * explicit check below is a second layer, matching the "never trust one
 * guard" pattern the rest of this codebase already uses for tracking IDs.
 *
 * Every event carries a stable, content-derived `eventID`. Unused today —
 * no server-side Conversions API call exists yet, see lib/analytics/capi.ts
 * — but this is exactly the field CAPI needs for browser/server event
 * deduplication, so it is threaded through now rather than retrofitted
 * later once CAPI goes live.
 */
function track(event: string, params: Record<string, unknown>, eventId: string): void {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  if (!getConsentSnapshot()?.marketing) return;
  window.fbq("track", event, params, { eventID: eventId });
}

/**
 * GA4 side of the same events (2026-12-18). Until now only the Meta Pixel
 * got them, so Analytics showed 0 € revenue while real orders came in.
 * Gated on the `analytics` consent category, the same one that loads
 * gtag in AnalyticsScripts.tsx. gtag loads afterInteractive, so an event
 * fired on first render (product view, the confirmation page's purchase)
 * can arrive before `window.gtag` exists: retry for a few seconds rather
 * than drop it. A visitor who never consented never gets gtag, so the
 * retries simply run out.
 */
function ga(event: string, params: Record<string, unknown>, attempt = 0): void {
  if (typeof window === "undefined") return;
  if (!getConsentSnapshot()?.analytics) return;
  if (typeof window.gtag !== "function") {
    if (attempt < 10) window.setTimeout(() => ga(event, params, attempt + 1), 500);
    return;
  }
  window.gtag("event", event, { currency: "EUR", ...params });
}

export function trackViewContent(product: {
  id: string;
  title: string;
  price: { amount: number };
}): void {
  track(
    "ViewContent",
    {
      content_ids: [product.id],
      content_name: product.title,
      content_type: "product",
      value: product.price.amount,
      currency: "EUR",
    },
    `view-${product.id}`
  );
  ga("view_item", {
    value: product.price.amount,
    items: [{ item_id: product.id, item_name: product.title, price: product.price.amount }],
  });
}

export function trackAddToCart(item: {
  variantId: string;
  title: string;
  unitPriceAmount: number;
  quantity: number;
}): void {
  track(
    "AddToCart",
    {
      content_ids: [item.variantId],
      content_name: item.title,
      content_type: "product",
      value: item.unitPriceAmount * item.quantity,
      currency: "EUR",
    },
    // Deliberately not time-based: two identical quick-adds in the same
    // render are two real AddToCart events, not a duplicate to suppress.
    `addtocart-${item.variantId}-${item.quantity}`
  );
  ga("add_to_cart", {
    value: item.unitPriceAmount * item.quantity,
    items: [{ item_id: item.variantId, item_name: item.title, price: item.unitPriceAmount, quantity: item.quantity }],
  });
}

export function trackInitiateCheckout(cart: {
  id: string;
  itemIds: string[];
  totalAmount: number;
}): void {
  track(
    "InitiateCheckout",
    {
      content_ids: cart.itemIds,
      content_type: "product",
      num_items: cart.itemIds.length,
      value: cart.totalAmount,
      currency: "EUR",
    },
    `checkout-${cart.id}`
  );
  ga("begin_checkout", { value: cart.totalAmount, items: cart.itemIds.map((id) => ({ item_id: id })) });
}

export function trackPurchase(order: {
  id: string;
  totalAmount: number;
  items?: Array<{ id: string; title: string; price: number; quantity: number }>;
}): void {
  track("Purchase", { value: order.totalAmount, currency: "EUR" }, `purchase-${order.id}`);
  ga("purchase", {
    transaction_id: order.id,
    value: order.totalAmount,
    items: (order.items ?? []).map((i) => ({ item_id: i.id, item_name: i.title, price: i.price, quantity: i.quantity })),
  });
}
