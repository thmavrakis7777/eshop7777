"use server";

import { cookies } from "next/headers";
import { revalidatePath, updateTag } from "next/cache";
import { getListingPathsForProducts } from "@/lib/data/categories";
import { SEARCH_STOCK_CACHE_TAG } from "@/lib/db/catalog";
import { ALL_PRODUCTS_PATH, DYNAMIC_LISTING_PATHS } from "@/lib/dynamic-listings";
import {
  CartError,
  isCartId,
  removeDiscount,
  setCartAddresses,
  setCartEmail,
  setShippingMethod,
  setTaxDocument,
} from "@/lib/db/cart";
import { CheckoutError, completeOrder, setOrderSource } from "@/lib/db/checkout";
import { normalizeTrafficSource } from "@/lib/traffic-source";
import type { CheckoutIssue } from "@/lib/checkout-issues";
import { recordCheckoutIssue } from "@/lib/checkout-progress";
import { CART_ID_COOKIE, getCart } from "@/lib/data/cart";
import { getCustomerId } from "@/lib/data/customer";
import { checkRateLimit, rateLimitKey } from "@/lib/auth/session";
import { getShippingOptionsForCart } from "@/lib/data/checkout";
import { sendOrderConfirmationEmail, sendOwnerOrderNotificationEmail } from "@/lib/email/send";
import { getOrderForEmail, markConfirmationEmailSent } from "@/lib/db/order-email";
import { isValidEmail, isValidPhone, isValidPostalCode } from "@/lib/checkout-validation";
import { normalizePhone, normalizePostalCode } from "@/lib/address-format";
import { saveOrderAddressToCustomer } from "@/lib/db/customer";
import { normalizeOrderNote } from "@/lib/order-note";
import type { Cart, ShippingOption } from "@/lib/types";

// Maps real failure codes to the Greek copy table in CHECKOUT_UX_SPEC.md §12.
// Never let a raw database message reach a customer.
function mapCheckoutError(err: unknown): string {
  if (err instanceof CheckoutError) {
    switch (err.code) {
      case "insufficient_inventory":
        return "Ένα προϊόν στο καλάθι σας δεν είναι πλέον διαθέσιμο στην ποσότητα που ζητήσατε.";
      case "on_order_payment":
        return "Για προϊόντα κατόπιν παραγγελίας η πληρωμή γίνεται μόνο με αντικαταβολή. Επιλέξτε αντικαταβολή και ολοκληρώστε την παραγγελία.";
      case "discount_unavailable":
        return "Ο κωδικός έκπτωσης δεν ισχύει πλέον: έχει ήδη χρησιμοποιηθεί ή έχει λήξει. Τον αφαιρέσαμε από το καλάθι. Ελέγξτε το νέο σύνολο και ολοκληρώστε την παραγγελία.";
      case "empty_cart":
        return "Το καλάθι σας είναι άδειο.";
      case "missing_details":
        return "Συμπληρώστε όλα τα απαραίτητα στοιχεία πριν ολοκληρώσετε την παραγγελία.";
      case "already_completed":
        return "Αυτή η παραγγελία έχει ήδη καταχωρηθεί.";
      case "not_found":
        return "Το καλάθι σας έληξε. Ξεκινήστε ξανά από το καλάθι.";
    }
  }
  if (err instanceof CartError) {
    if (err.code === "insufficient_inventory") {
      return "Ένα προϊόν στο καλάθι σας δεν είναι πλέον διαθέσιμο στην ποσότητα που ζητήσατε.";
    }
    if (err.code === "not_found") return "Δεν είναι διαθέσιμη αυτή η μέθοδος αποστολής. Δοκιμάστε ξανά.";
  }
  return "Κάτι πήγε στραβά. Δοκιμάστε ξανά.";
}

/** The same failure, as counted in Admin → Στατιστικά; null when it isn't a lost sale. */
function checkoutIssue(err: unknown): CheckoutIssue | null {
  if (!(err instanceof CheckoutError || err instanceof CartError)) return "error";
  switch (err.code) {
    case "insufficient_inventory":
    case "on_order_payment":
    case "discount_unavailable":
    case "missing_details":
    case "not_found":
      return err.code;
    case "already_completed":
    case "empty_cart":
      return null;
    default:
      return "error";
  }
}

async function countFailure(err: unknown): Promise<void> {
  const issue = checkoutIssue(err);
  if (issue) await recordCheckoutIssue(issue);
}

async function requireCartId(): Promise<string | null> {
  const id = (await cookies()).get(CART_ID_COOKIE)?.value;
  return isCartId(id) ? id : null;
}

export type CheckoutActionResult = { ok: true; cart: Cart } | { ok: false; error: string; cart: Cart | null };

const EXPIRED = "Το καλάθι σας έληξε. Ξεκινήστε ξανά από το καλάθι.";

async function cartResultFrom(run: (cartId: string) => Promise<unknown>): Promise<CheckoutActionResult> {
  const cartId = await requireCartId();
  if (!cartId) return { ok: false, error: EXPIRED, cart: null };
  try {
    await run(cartId);
    revalidatePath("/checkout");
    const cart = await getCart();
    return cart ? { ok: true, cart } : { ok: false, error: EXPIRED, cart: null };
  } catch (err) {
    return { ok: false, error: mapCheckoutError(err), cart: await getCart() };
  }
}

// Server-side format check, not just the client's — this is what ends up as
// Resend's `to` address for the order-confirmation email, and a Server
// Action is a public endpoint the browser's own validation never protects.
export async function updateCheckoutEmailAction(email: string): Promise<CheckoutActionResult> {
  if (!isValidEmail(email)) {
    return { ok: false, error: "Μη έγκυρη διεύθυνση email.", cart: await getCart() };
  }
  return cartResultFrom((cartId) => setCartEmail(cartId, email));
}

export type CheckoutDetails = {
  firstName: string;
  lastName: string;
  phone: string;
  street: string;
  number: string;
  area?: string;
  postalCode: string;
  city: string;
  billingDiffers: boolean;
  billing?: { street: string; number: string; area?: string; postalCode: string; city: string };
};

export type CheckoutDetailsResult =
  | { ok: true; cart: Cart; shippingOptions: ShippingOption[] }
  | { ok: false; error: string; cart: Cart | null };

/**
 * One write for both visual sections ("Στοιχεία παραλήπτη" + "Διεύθυνση
 * παράδοσης") — they are a single address object, so splitting this would be
 * two partial writes to the same row for no benefit. Country is always "gr",
 * not a form field, per the approved checkout spec.
 */
export async function updateCheckoutDetailsAction(details: CheckoutDetails): Promise<CheckoutDetailsResult> {
  const cartId = await requireCartId();
  if (!cartId) return { ok: false, error: EXPIRED, cart: null };

  // Server-side format check, not just the client's (checkout-form-state.ts)
  // — a Server Action is a public endpoint the browser's own validation
  // never protects. Checked before setCartAddresses persists anything and
  // before getShippingOptionsForCart below decides Heraklion vs nationwide
  // shipping from this same address.
  const postalCodes = [details.postalCode, ...(details.billingDiffers && details.billing ? [details.billing.postalCode] : [])];
  if (postalCodes.some((code) => !isValidPostalCode(code))) {
    return { ok: false, error: "Ο ταχυδρομικός κώδικας δεν είναι έγκυρος.", cart: await getCart() };
  }
  // Checked here too now, not only in the browser — this is the number the
  // courier calls. Stored normalised (10 digits, "71201"), whatever form it
  // was typed or autofilled in (CHECKOUT_PREFILL_GOOGLE_SPEC.md A2/A3).
  if (!isValidPhone(details.phone)) {
    return { ok: false, error: "Το τηλέφωνο δεν είναι έγκυρο.", cart: await getCart() };
  }
  const phone = normalizePhone(details.phone);

  const shippingAddress = {
    first_name: details.firstName,
    last_name: details.lastName,
    phone,
    address_1: `${details.street} ${details.number}`.trim(),
    address_2: details.area || null,
    postal_code: normalizePostalCode(details.postalCode),
    city: details.city,
    country_code: "gr",
  };
  const billingAddress =
    details.billingDiffers && details.billing
      ? {
          first_name: details.firstName,
          last_name: details.lastName,
          phone,
          address_1: `${details.billing.street} ${details.billing.number}`.trim(),
          address_2: details.billing.area || null,
          postal_code: normalizePostalCode(details.billing.postalCode),
          city: details.billing.city,
          country_code: "gr",
        }
      : shippingAddress;

  try {
    await setCartAddresses(cartId, shippingAddress, billingAddress);
    const [cart, shippingOptions] = await Promise.all([getCart(), getShippingOptionsForCart(cartId)]);
    revalidatePath("/checkout");
    if (cart && shippingOptions.length === 0) await recordCheckoutIssue("no_shipping");
    return cart ? { ok: true, cart, shippingOptions } : { ok: false, error: EXPIRED, cart: null };
  } catch (err) {
    await countFailure(err);
    return { ok: false, error: mapCheckoutError(err), cart: await getCart() };
  }
}

export type TaxDocumentDetails =
  | { type: "receipt" }
  | { type: "invoice"; companyName: string; afm: string; doy: string; activity: string };

/**
 * Tax-document details are real columns now. Under Medusa they lived in
 * cart.metadata, where a write MERGED rather than replaced — so switching
 * back to "receipt" had to send explicit nulls or the stale ΑΦΜ survived,
 * a real bug that storage shape invited. A plain UPDATE cannot do that.
 */
export async function updateTaxDocumentAction(details: TaxDocumentDetails): Promise<CheckoutActionResult> {
  return cartResultFrom((cartId) => setTaxDocument(cartId, details));
}

export async function setShippingMethodAction(optionId: string): Promise<CheckoutActionResult> {
  return cartResultFrom((cartId) => setShippingMethod(cartId, optionId));
}

export type CheckoutCompleteResult =
  | { ok: true; orderId: string; displayId: number }
  // `cart` only when the attempt changed it (a dead discount code removed).
  | { ok: false; error: string; cart?: Cart | null };

/**
 * Places the order.
 *
 * Everything that must be atomic happens inside completeOrder's single
 * transaction (lib/db/checkout.ts). Medusa required creating a payment
 * collection and opening a payment session against a provider before a cart
 * could complete — pure ceremony for cash on delivery, and all of it is gone.
 *
 * The confirmation email is sent AFTER the transaction commits, and
 * sendOrderConfirmationEmail never throws: an email outage must not cost the
 * customer an order that is already placed and whose stock is already
 * deducted.
 *
 * `saveAddress` is the "Αποθήκευση διεύθυνσης στον λογαριασμό μου" checkbox
 * (CHECKOUT_PREFILL_GOOGLE_SPEC.md §2.4). It only ever acts for the session's
 * own signed-in customer, copies the committed order's address (never a
 * browser-supplied one), and runs after the order like the emails do: a
 * failure to save it must not turn a placed order into an error.
 *
 * `note` is «Σχόλια παραγγελίας», cleaned and capped here on the server
 * (normalizeOrderNote) whatever the browser sent.
 */
export async function completeCheckoutAction(
  paymentMethodCode: string,
  options: { saveAddress?: boolean; note?: string; source?: string } = {}
): Promise<CheckoutCompleteResult> {
  const cartId = await requireCartId();
  if (!cartId) return { ok: false, error: EXPIRED };
  // Each order reserves stock and sends emails; far above any real shopper.
  if (!(await checkRateLimit(await rateLimitKey("checkout-complete"), 20, 3600))) {
    return { ok: false, error: "Πάρα πολλές προσπάθειες. Δοκιμάστε ξανά σε λίγο." };
  }

  const customerId = await getCustomerId();
  // Read before completeOrder consumes the cart: the product pages this
  // order sells from, so their cached copies can show the new stock below.
  const soldProductHandles = [...new Set((await getCart())?.items.map((i) => i.productHandle) ?? [])];
  let order;
  try {
    order = await completeOrder(cartId, customerId, paymentMethodCode, normalizeOrderNote(options.note));
  } catch (err) {
    await countFailure(err);
    if (err instanceof CheckoutError && err.code === "discount_unavailable") {
      await removeDiscount(cartId);
      return { ok: false, error: mapCheckoutError(err), cart: await getCart() };
    }
    return { ok: false, error: mapCheckoutError(err) };
  }

  (await cookies()).delete(CART_ID_COOKIE);

  // Where the visit came from (lib/traffic-source.ts). Informational only:
  // a failure here must never turn a placed order into an error.
  const source = normalizeTrafficSource(options.source);
  if (source) {
    try {
      await setOrderSource(order.id, source);
    } catch (err) {
      console.error("[checkout] ORDER_SOURCE_FAILED", { orderId: order.id, error: String(err) });
    }
  }
  // CheckoutForm empties the browser's cart itself (receiveCart(null)).
  // Revalidating the whole layout here, as before, would now discard every
  // cached page of the shop on each order (PAGE_CACHING_SPEC.md). Only what
  // shows the sold products is refreshed: their own pages, every category
  // grid that lists them, the sale/best-sellers/new listings, the homepage, and the search results' stock, so a
  // product that just sold out stops showing as available everywhere.
  // Checkout re-checks stock live either way, so nothing can be oversold.
  for (const handle of soldProductHandles) revalidatePath(`/proionta/${handle}`);
  try {
    for (const path of await getListingPathsForProducts(soldProductHandles)) revalidatePath(path);
    for (const path of [...DYNAMIC_LISTING_PATHS, ALL_PRODUCTS_PATH]) revalidatePath(path);
    revalidatePath("/");
    updateTag(SEARCH_STOCK_CACHE_TAG);
  } catch (err) {
    // The order is placed; a failed refresh only delays what grids show.
    console.error("[checkout] LISTING_REVALIDATE_FAILED", { orderId: order.id, error: String(err) });
  }

  if (options.saveAddress && customerId) {
    try {
      await saveOrderAddressToCustomer(customerId, order.id);
    } catch (err) {
      console.error("[checkout] SAVE_ADDRESS_TO_ACCOUNT_FAILED", { orderId: order.id, error: String(err) });
    }
  }

  // The order is already committed above — nothing from here on may throw
  // back to the customer. sendOrderConfirmationEmail itself never throws,
  // but the read that gathers its data is a real query and must be guarded
  // the same way, or a transient DB hiccup on this one read would turn an
  // already-successful order into a customer-facing error page.
  //
  // Fetched once, used for both emails — one query, two independent sends.
  // Each send is its own try/catch: the owner not getting notified must
  // never affect whether the customer's own confirmation went out, and
  // vice versa. Neither can double-fire on a retry — completeOrder above
  // already flips the cart to 'completed' inside its own transaction, so a
  // second call for the same cart fails at that step, before either send
  // is ever reached.
  try {
    const emailData = await getOrderForEmail(order.id);
    if (emailData) {
      try {
        const sent = await sendOrderConfirmationEmail(emailData);
        if (sent) await markConfirmationEmailSent(order.id);
      } catch (err) {
        console.error("[checkout] ORDER_CONFIRMATION_EMAIL_FAILED", { orderId: order.id, error: String(err) });
      }
      try {
        await sendOwnerOrderNotificationEmail(emailData);
      } catch (err) {
        console.error("[checkout] OWNER_NOTIFICATION_EMAIL_FAILED", { orderId: order.id, error: String(err) });
      }
    }
  } catch (err) {
    console.error("[checkout] ORDER_EMAIL_DATA_FAILED", { orderId: order.id, error: String(err) });
  }

  return { ok: true, orderId: order.id, displayId: order.orderNumber };
}
