"use server";

import { cookies } from "next/headers";
import {
  CartError,
  addItem,
  applyDiscount,
  createCart,
  isActiveCart,
  isCartId,
  removeDiscount,
  removeItem,
  updateItemQuantity,
} from "@/lib/db/cart";
import { CART_ID_COOKIE, getCart } from "@/lib/data/cart";
import { getCustomerId } from "@/lib/data/customer";
import { checkRateLimit, rateLimitKey } from "@/lib/auth/session";
import type { Cart } from "@/lib/types";

// Guest cart persists across visits, not just one browser session — 30 days
// is a reasonable "gave up on this cart" horizon without being forever, and
// matches shop.cart.expires_at's default.
const CART_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/**
 * The only place the cart_id cookie is ever written (also called from
 * lib/actions/customer.ts after a login/register cart merge, which needs to
 * repoint the cookie at a different — possibly pre-existing — cart id).
 * httpOnly: nothing client-side reads this cookie — the cart is always
 * resolved server-side — so keeping it out of `document.cookie` removes it
 * as an XSS target at no cost.
 */
export async function setCartIdCookie(id: string): Promise<void> {
  const jar = await cookies();
  jar.set(CART_ID_COOKIE, id, {
    maxAge: CART_COOKIE_MAX_AGE,
    sameSite: "lax",
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
}

async function getOrCreateCartId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(CART_ID_COOKIE)?.value;
  // A non-uuid value is a leftover Medusa cart id from before the migration —
  // replaced rather than trusted, so a returning shopper silently gets a
  // fresh cart instead of an error.
  // Only a cart still open for shopping. One already ordered from (on another
  // device, or when the checkout's answer never arrived) or merged at login
  // stays in this browser's cookie, and every add used to fail as «έληξε».
  if (isCartId(existing) && (await isActiveCart(existing))) return existing;

  const id = await createCart();
  await setCartIdCookie(id);
  return id;
}

// Maps real error codes to the Greek copy table in CART_UX_SPEC.md §14.
// Never let a raw database or HTTP message reach a customer.
function mapCartError(err: unknown): string {
  if (err instanceof CartError) {
    switch (err.code) {
      case "insufficient_inventory":
        return "Δεν υπάρχει αρκετό απόθεμα για αυτή την ποσότητα.";
      case "expired_code":
        return "Ο κωδικός έχει λήξει.";
      case "used_code":
        return "Ο κωδικός έχει ήδη χρησιμοποιηθεί.";
      case "invalid_code":
        return "Ο κωδικός δεν είναι έγκυρος.";
      case "min_subtotal":
        return "Το καλάθι σας δεν φτάνει το ελάχιστο ποσό για αυτόν τον κωδικό.";
      case "not_found":
        return "Αυτό το προϊόν δεν είναι πλέον διαθέσιμο.";
      case "invalid_quantity":
        return "Μη έγκυρη ποσότητα.";
      case "length_out_of_range":
        return "Επιλέξτε μήκος μέσα στα επιτρεπτά όρια του προϊόντος.";
    }
  }
  return "Κάτι πήγε στραβά. Δοκιμάστε ξανά.";
}

export type CartActionResult = { ok: true; cart: Cart } | { ok: false; error: string; cart: Cart | null };

// No revalidatePath here, deliberately. Any revalidation inside a server
// action makes Next re-render the *whole current page* into the response
// (measured: 221 KB for one Add to Cart) and wipe the router cache, so every
// visible link prefetches again (25+ requests). The Cart returned below is
// all any caller needs: it goes into the shared client cart
// (CartUIProvider.receiveCart), which the header badge, drawer, /kalathi and
// /checkout all read. Speed audit SPD-08; CART_STATE_SPEC.md.
async function resultFrom(run: () => Promise<unknown>): Promise<CartActionResult> {
  try {
    await run();
    const cart = await getCart();
    // The mutation succeeded but the cart vanished underneath us (pruned
    // between write and read-back) — surface the same "expired" state the UI
    // already knows how to show.
    if (!cart) return { ok: false, error: "Το καλάθι σας έληξε. Ξεκινήστε ένα νέο.", cart: null };
    return { ok: true, cart };
  } catch (err) {
    return { ok: false, error: mapCartError(err), cart: await getCart() };
  }
}

async function requireCartId(): Promise<string | null> {
  const id = (await cookies()).get(CART_ID_COOKIE)?.value;
  return isCartId(id) ? id : null;
}

const EXPIRED: CartActionResult = { ok: false, error: "Το καλάθι σας έληξε. Ξεκινήστε ένα νέο.", cart: null };

export async function getCartAction(): Promise<Cart | null> {
  return getCart();
}

export async function addLineItemAction(variantId: string, quantity = 1): Promise<CartActionResult> {
  // Unauthenticated, DB-writing action — same reasoning as promo-code below.
  // A generous per-add budget: browsing and adding several products in a row
  // is normal use; a scripted loop hammering this to spam cart rows is not.
  if (!(await checkRateLimit(await rateLimitKey("add-to-cart"), 30, 300))) {
    return { ok: false, error: "Πάρα πολλές προσπάθειες. Δοκιμάστε ξανά σε λίγο.", cart: await getCart() };
  }
  return resultFrom(async () => {
    const cartId = await getOrCreateCartId();
    await addItem(cartId, variantId, quantity);
  });
}

export async function updateLineItemQuantityAction(lineItemId: string, quantity: number): Promise<CartActionResult> {
  const cartId = await requireCartId();
  if (!cartId) return EXPIRED;
  // Higher budget than add-to-cart: a customer reviewing several cart lines
  // (+/- clicks, typed quantities committed on blur/Enter — see
  // QuantityStepper) can easily rack up more of these than adds in the same
  // window. Still a hard ceiling against a scripted loop.
  if (!(await checkRateLimit(await rateLimitKey("update-cart-quantity"), 60, 300))) {
    return { ok: false, error: "Πάρα πολλές προσπάθειες. Δοκιμάστε ξανά σε λίγο.", cart: await getCart() };
  }
  return resultFrom(() => updateItemQuantity(cartId, lineItemId, quantity));
}

export async function removeLineItemAction(lineItemId: string): Promise<CartActionResult> {
  const cartId = await requireCartId();
  if (!cartId) return EXPIRED;
  return resultFrom(() => removeItem(cartId, lineItemId));
}

export async function applyPromoCodeAction(code: string): Promise<CartActionResult> {
  const cartId = await requireCartId();
  if (!cartId) return EXPIRED;
  // Unauthenticated, unlimited-guess codes are an enumeration surface — a
  // typo-retry budget is generous, a scripted sweep of the codespace is not.
  if (!(await checkRateLimit(await rateLimitKey("promo-code"), 20, 300))) {
    return { ok: false, error: "Πάρα πολλές προσπάθειες. Δοκιμάστε ξανά σε λίγο.", cart: await getCart() };
  }
  const customerId = await getCustomerId();
  return resultFrom(() => applyDiscount(cartId, code, customerId));
}

export async function removePromoCodeAction(code: string): Promise<CartActionResult> {
  const cartId = await requireCartId();
  if (!cartId) return EXPIRED;
  return resultFrom(() => removeDiscount(cartId, code));
}
