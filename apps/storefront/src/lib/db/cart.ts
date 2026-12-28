import "server-only";
import { sql, type Tx } from "@/lib/db/client";
import { toneFor } from "@/lib/db/catalog";
import { publicImageUrl } from "@/lib/storage/urls";
import { isHeraklionAddress } from "@/lib/heraklion";
import { cartItemCount, computeTotals, eur } from "@/lib/cart-totals";
import type { Cart, CartLineItem } from "@/lib/types";
import { isQuantityAvailable } from "@/lib/stock";
import { maxSteps, minSteps, stepPriceCents } from "@/lib/length";

/**
 * The cart engine. Replaces Medusa's cart module, its line-item adjustments,
 * its promotion application methods, and the four tables behind them.
 *
 * Totals are computed from the cart's own rows by one function,
 * computeTotals (lib/cart-totals.ts — shared with the browser since SPD-09)
 * — the storefront never has to reconcile a `subtotal` that silently folds in
 * shipping (the exact Medusa quirk documented in the old lib/data/cart.ts,
 * where `subtotal` and `item_subtotal` meant different things).
 *
 * Money is VAT-INCLUSIVE integer cents throughout (Greek B2C law). `vatTotal`
 * is a derived breakdown line, never added on top.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Guards every cart-id lookup. Returning visitors can still be carrying a
 * `cart_id` cookie holding a *Medusa* id (`cart_01J…`), which is not a uuid —
 * passing it to Postgres raises `invalid input syntax for type uuid` rather
 * than simply finding nothing. Treated as "no cart", the same as an expired
 * one, so the migration is invisible to anyone mid-shop.
 */
export const isCartId = (id: string | undefined | null): id is string => Boolean(id && UUID_RE.test(id));

type CartRow = {
  id: string;
  customer_id: string | null;
  email: string | null;
  shipping_address: AddressJson | null;
  billing_address: AddressJson | null;
  tax_document_type: "receipt" | "invoice";
  invoice_company_name: string | null;
  invoice_afm: string | null;
  invoice_doy: string | null;
  invoice_activity: string | null;
  shipping_method_id: string | null;
  shipping_name: string | null;
  shipping_price_cents: number | null;
  shipping_free_over_cents: number | null;
  shipping_is_pickup: boolean | null;
  shipping_heraklion_only: boolean | null;
  discount_code: string | null;
  discount_type: "percentage" | "fixed" | null;
  discount_value: number | null;
  discount_min_subtotal_cents: number | null;
  items: ItemRow[];
};

type ItemRow = {
  id: string;
  variant_id: string;
  quantity: number;
  title: string;
  sku: string | null;
  product_slug: string;
  unit_price_cents: number;
  compare_at_price_cents: number | null;
  // Joined live from the product, not frozen onto the line like price is:
  // if the owner corrects a shipping cost, open carts should reflect it.
  shipping_cost_cents: number | null;
  // Also joined live (not snapshotted) — a newly uploaded photo should show up
  // in an already-open cart without the customer re-adding the item.
  image_path: string | null;
  // Live variant stock — see CartLineItem.stockQuantity in lib/types.ts.
  stock_quantity: number;
  allow_backorder: boolean;
  // Colour variants (0043): the line's colour, live from the variant.
  variant_title: string | null;
  swatch_hex: string | null;
  // Sold by length (0044): the line's quantity is in these steps.
  length_step_cm: number | null;
  length_min_cm: number | null;
  length_max_cm: number | null;
  // Live from the product's category (0045) — see CartLineItem.noCourier.
  no_courier: boolean;
};

export type AddressJson = {
  first_name?: string | null;
  last_name?: string | null;
  address_1?: string | null;
  address_2?: string | null;
  city?: string | null;
  postal_code?: string | null;
  country_code?: string | null;
  phone?: string | null;
};

/**
 * The cart's saved addresses exactly as stored, for filling the checkout
 * form back in after a refresh or a return visit
 * (CHECKOUT_PREFILL_GOOGLE_SPEC.md §2.1). Cart.shippingAddress can't serve:
 * it's display-shaped (one combined name, one address line) and travels to
 * every page's header and cart drawer, so the raw fields are read here, by
 * /checkout alone, rather than added to every Cart. Never throws — without
 * them the form simply starts empty, as it always used to.
 */
export async function getCartAddressFields(
  cartId: string
): Promise<{ shipping: AddressJson | null; billing: AddressJson | null }> {
  try {
    const [row] = await sql<{ shipping_address: AddressJson | null; billing_address: AddressJson | null }[]>`
      SELECT shipping_address, billing_address FROM shop.cart WHERE id = ${cartId}`;
    return { shipping: row?.shipping_address ?? null, billing: row?.billing_address ?? null };
  } catch (err) {
    console.error("[checkout] CART_ADDRESS_PREFILL_READ_FAILED", { cartId, error: String(err) });
    return { shipping: null, billing: null };
  }
}

export function toAddressSummary(a: AddressJson) {
  return {
    fullName: [a.first_name, a.last_name].filter(Boolean).join(" "),
    addressLine1: a.address_1 ?? "",
    addressLine2: a.address_2 ?? undefined,
    city: a.city ?? "",
    postalCode: a.postal_code ?? "",
    phone: a.phone ?? undefined,
  };
}

// One query for the whole cart: header, joined shipping method and discount,
// plus items as an aggregated JSON array. The Medusa version needed a `fields`
// string listing every relation to expand.
const cartQuery = (id: string) => sql<CartRow[]>`
  SELECT c.id, c.customer_id, c.email,
         c.shipping_address, c.billing_address,
         c.tax_document_type, c.invoice_company_name, c.invoice_afm,
         c.invoice_doy, c.invoice_activity,
         c.shipping_method_id,
         sm.name AS shipping_name, sm.price_cents AS shipping_price_cents,
         sm.free_over_cents AS shipping_free_over_cents, sm.is_pickup AS shipping_is_pickup,
         sm.heraklion_only AS shipping_heraklion_only,
         d.code AS discount_code, d.type AS discount_type, d.value AS discount_value,
         d.min_subtotal_cents AS discount_min_subtotal_cents,
         COALESCE((
           SELECT json_agg(json_build_object(
             'id', i.id, 'variant_id', i.variant_id, 'quantity', i.quantity,
             'title', i.title, 'sku', i.sku, 'product_slug', i.product_slug,
             'unit_price_cents', i.unit_price_cents,
             'compare_at_price_cents', i.compare_at_price_cents,
             'shipping_cost_cents', p.shipping_cost_cents,
             'image_path', img.storage_path,
             'stock_quantity', v.stock_quantity,
             'allow_backorder', v.allow_backorder,
             'variant_title', v.title,
             'swatch_hex', v.swatch_hex,
             'length_step_cm', p.length_step_cm,
             'length_min_cm', p.length_min_cm,
             'length_max_cm', p.length_max_cm,
             'no_courier', COALESCE(cat.no_courier, false)
           ) ORDER BY i.created_at)
           FROM shop.cart_item i
           LEFT JOIN shop.product_variant v ON v.id = i.variant_id
           LEFT JOIN shop.product p ON p.id = v.product_id
           LEFT JOIN shop.category cat ON cat.id = p.category_id
           -- The line's colour photo when it has one (0043), else the main.
           LEFT JOIN LATERAL (
             SELECT storage_path FROM shop.product_image
              WHERE product_id = p.id
              ORDER BY (id = v.image_id) IS TRUE DESC, position LIMIT 1
           ) img ON true
          WHERE i.cart_id = c.id
         ), '[]'::json) AS items
    FROM shop.cart c
    LEFT JOIN shop.shipping_method sm ON sm.id = c.shipping_method_id
    -- Only while the code can still be redeemed — the rules completeOrder
    -- applies. A code used in another cart, expired or switched off must not
    -- keep showing a discount the order would not get.
    LEFT JOIN shop.discount d ON d.id = c.discount_id AND d.is_active
          AND (d.starts_at IS NULL OR d.starts_at <= now())
          AND (d.ends_at IS NULL OR d.ends_at > now())
          AND (d.max_redemptions IS NULL OR d.redemption_count < d.max_redemptions)
   WHERE c.id = ${id} AND c.status = 'active'
   LIMIT 1`;

function toDomainCart(r: CartRow): Cart {
  const items: CartLineItem[] = r.items.map((i) => ({
    id: i.id,
    variantId: i.variant_id,
    productHandle: i.product_slug,
    title: i.title,
    quantity: i.quantity,
    code: i.sku,
    unitPrice: eur(i.unit_price_cents),
    compareAtUnitPrice:
      i.compare_at_price_cents && i.compare_at_price_cents > i.unit_price_cents
        ? eur(i.compare_at_price_cents)
        : undefined,
    lineTotal: eur(i.unit_price_cents * i.quantity),
    placeholderTone: toneFor(i.product_slug),
    imageUrl: publicImageUrl(i.image_path),
    hasExtraShipping: (i.shipping_cost_cents ?? 0) > 0,
    shippingCostCents: i.shipping_cost_cents,
    stockQuantity: i.stock_quantity,
    allowBackorder: i.allow_backorder,
    noCourier: i.no_courier,
    ...(i.swatch_hex && i.variant_title ? { colour: { name: i.variant_title, hex: i.swatch_hex } } : {}),
    ...(i.length_step_cm != null && i.length_min_cm != null && i.length_max_cm != null
      ? { length: { stepCm: i.length_step_cm, minCm: i.length_min_cm, maxCm: i.length_max_cm } }
      : {}),
  }));

  // Built once, used twice: to price this snapshot, and handed to the
  // browser as `pricing` so an optimistic edit re-runs the same
  // computeTotals with the same rules (recomputeTotals, SPD-09).
  const pricing: Cart["pricing"] = {
    discount:
      r.discount_type && r.discount_value != null
        ? {
            type: r.discount_type,
            value: r.discount_value,
            min_subtotal_cents: r.discount_min_subtotal_cents ?? 0,
          }
        : null,
    shipping:
      r.shipping_price_cents != null
        ? {
            price_cents: r.shipping_price_cents,
            free_over_cents: r.shipping_free_over_cents,
            is_pickup: r.shipping_is_pickup ?? false,
            heraklion_only: r.shipping_heraklion_only ?? false,
          }
        : null,
  };
  const totals = computeTotals({ items: r.items, ...pricing });

  return {
    id: r.id,
    email: r.email ?? undefined,
    items,
    itemCount: cartItemCount(items),
    subtotal: eur(totals.subtotalCents),
    discountTotal: eur(totals.discountCents),
    shippingTotal: eur(totals.shippingCents),
    vatTotal: eur(totals.vatCents),
    vatRate: totals.vatRate,
    hasShippingMethod: r.shipping_price_cents != null,
    shippingMethodId: r.shipping_method_id ?? undefined,
    total: eur(totals.totalCents),
    pricing,
    // One discount per cart. Medusa allowed a list; a second code now replaces
    // the first rather than stacking, which is what a single-discount store
    // actually wants and removes a whole class of "which order do they apply
    // in" ambiguity. The domain type stays an array so the UI is unchanged.
    promotions:
      r.discount_code && r.discount_type
        ? [
            {
              code: r.discount_code,
              percentage: r.discount_type === "percentage" ? (r.discount_value ?? undefined) : undefined,
            },
          ]
        : [],
    shippingAddress: r.shipping_address ? toAddressSummary(r.shipping_address) : undefined,
    billingAddress: r.billing_address ? toAddressSummary(r.billing_address) : undefined,
    taxDocumentType: r.tax_document_type,
    ...(r.tax_document_type === "invoice" && (r.invoice_company_name || r.invoice_afm)
      ? {
          invoiceDetails: {
            companyName: r.invoice_company_name ?? "",
            afm: r.invoice_afm ?? "",
            doy: r.invoice_doy ?? "",
            activity: r.invoice_activity ?? "",
          },
        }
      : {}),
    // Stamped here, the single place every Cart is built, so every copy the
    // browser holds can say how fresh it is — see Cart.fetchedAt.
    fetchedAt: Date.now(),
  };
}

/** Read-only, never throws — called from RootLayout on every page. */
export async function getCartById(cartId: string | undefined | null): Promise<Cart | null> {
  if (!isCartId(cartId)) return null;
  try {
    const rows = await cartQuery(cartId);
    return rows[0] ? toDomainCart(rows[0]) : null;
  } catch {
    return null;
  }
}

export async function isActiveCart(cartId: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM shop.cart WHERE id = ${cartId} AND status = 'active'`;
  return rows.length > 0;
}

export async function createCart(customerId?: string | null): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO shop.cart (customer_id) VALUES (${customerId ?? null}) RETURNING id`;
  return row.id;
}

/**
 * Runs on login/register. Two cases:
 *
 *  - The customer has no other active cart (the common case, especially a
 *    first-ever login): the guest cart is simply claimed — one UPDATE, no
 *    merge needed.
 *  - The customer already has an active cart (returning on a second device,
 *    or logged out and back in without checking out): the guest cart's
 *    lines are folded into it via the existing `addItem()` — which already
 *    sums quantities on a shared variant and enforces stock — then the
 *    now-empty guest cart is marked `abandoned` (kept for audit, not
 *    deleted). A line whose variant was deactivated or is out of stock is
 *    skipped rather than failing the whole merge; login must never break
 *    because of one stale cart line.
 *
 * Returns the id of the cart that should now be in the `cart_id` cookie.
 */
export async function mergeGuestCartIntoCustomer(customerId: string, guestCartId: string): Promise<string> {
  const [existing] = await sql<{ id: string }[]>`
    SELECT id FROM shop.cart
     WHERE customer_id = ${customerId} AND status = 'active' AND id <> ${guestCartId}
     ORDER BY updated_at DESC
     LIMIT 1`;

  if (!existing) {
    await sql`UPDATE shop.cart SET customer_id = ${customerId} WHERE id = ${guestCartId} AND status = 'active'`;
    return guestCartId;
  }

  const guestItems = await sql<{ variant_id: string; quantity: number }[]>`
    SELECT i.variant_id, i.quantity
      FROM shop.cart_item i
      JOIN shop.cart c ON c.id = i.cart_id AND c.status = 'active' -- never re-add an ordered cart's items
     WHERE i.cart_id = ${guestCartId}`;

  for (const item of guestItems) {
    try {
      await addItem(existing.id, item.variant_id, item.quantity);
    } catch (err) {
      if (err instanceof CartError) continue;
      throw err;
    }
  }

  await sql`UPDATE shop.cart SET status = 'abandoned' WHERE id = ${guestCartId} AND status = 'active'`;
  return existing.id;
}

/** Errors the actions layer maps to the Greek copy table in CART_UX_SPEC §14. */
export class CartError extends Error {
  constructor(message: string, public readonly code: CartErrorCode) {
    super(message);
  }
}
export type CartErrorCode =
  | "insufficient_inventory"
  | "not_found"
  | "invalid_code"
  | "expired_code"
  | "used_code"
  | "min_subtotal"
  | "invalid_quantity"
  // A length product (LENGTH_SALES_SPEC.md) asked for below its minimum or
  // above its per-order maximum — e.g. a 0,5 μ quick add of a 1 μ minimum.
  | "length_out_of_range";

/**
 * A length product's limits (0044), checked by addItem and
 * updateItemQuantity against the line's total steps. Sold-by-the-piece
 * products (step NULL) pass straight through.
 */
function assertLengthInRange(
  steps: number,
  p: { length_step_cm: number | null; length_min_cm: number | null; length_max_cm: number | null }
) {
  if (p.length_step_cm == null || p.length_min_cm == null || p.length_max_cm == null) return;
  const rule = { stepCm: p.length_step_cm, minCm: p.length_min_cm, maxCm: p.length_max_cm };
  if (steps < minSteps(rule) || steps > maxSteps(rule)) {
    throw new CartError("Length out of range", "length_out_of_range");
  }
}

/**
 * Adds a variant to the cart, or increases the quantity if it is already
 * there (the unique index on (cart_id, variant_id) makes that an upsert
 * rather than a read-then-write race).
 *
 * Price and title are snapshotted from the live variant at add time — the
 * cart shows what the customer saw. Order completion re-prices from the
 * variant again, so a stale snapshot can never be what is charged.
 */
export async function addItem(cartId: string, variantId: string, quantity: number): Promise<void> {
  // The browser is never trusted for this: a Server Action's arguments can be
  // called directly (devtools, a hand-built request) with anything, bypassing
  // whatever the UI would have allowed. addItem only ever means "add N more",
  // so 0/negative/decimal/NaN/Infinity are all rejected here, before the
  // transaction — the one authoritative point every add-to-cart path (PDP,
  // quick-add) funnels through.
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new CartError("Invalid quantity", "invalid_quantity");
  }

  await sql.begin(async (tx: Tx) => {
    const [v] = await tx<
      {
        id: string;
        sku: string;
        price_cents: number;
        compare_at_price_cents: number | null;
        stock_quantity: number;
        allow_backorder: boolean;
        title: string;
        variant_title: string;
        slug: string;
        length_step_cm: number | null;
        length_min_cm: number | null;
        length_max_cm: number | null;
        no_courier: boolean;
      }[]
    >`SELECT v.id, v.sku, v.price_cents, v.compare_at_price_cents,
             v.stock_quantity, v.allow_backorder, v.title AS variant_title,
             p.title, p.slug, p.length_step_cm, p.length_min_cm, p.length_max_cm,
             COALESCE(c.no_courier, false) AS no_courier
        FROM shop.product_variant v
        JOIN shop.product p ON p.id = v.product_id
        LEFT JOIN shop.category c ON c.id = p.category_id
       WHERE v.id = ${variantId} AND v.is_active AND p.is_active`;

    if (!v) throw new CartError("Variant not found", "not_found");

    const [existing] = await tx<{ quantity: number }[]>`
      SELECT quantity FROM shop.cart_item WHERE cart_id = ${cartId} AND variant_id = ${variantId}`;
    const desired = (existing?.quantity ?? 0) + quantity;
    assertLengthInRange(desired, v);

    // A length product's variant is priced per metre; the cart line is
    // priced per step (lib/length.ts), so unit × quantity stays the total.
    // A price that doesn't split into whole-cent steps is refused by the
    // dashboard — reaching here with one is a data error, never rounded.
    let unitCents = v.price_cents;
    let compareAtCents = v.compare_at_price_cents;
    if (v.length_step_cm != null) {
      const unit = stepPriceCents(v.price_cents, v.length_step_cm);
      if (unit == null) throw new CartError("Price does not split into steps", "not_found");
      unitCents = unit;
      compareAtCents =
        v.compare_at_price_cents != null ? stepPriceCents(v.compare_at_price_cents, v.length_step_cm) : null;
    }

    // lib/stock.ts: the stock is the limit, except a «Κατόπιν παραγγελίας»
    // product at stock 0, which can be ordered in any quantity.
    if (!isQuantityAvailable(desired, v.stock_quantity, v.allow_backorder)) {
      throw new CartError("Not enough stock", "insufficient_inventory");
    }

    await tx`
      INSERT INTO shop.cart_item (
        cart_id, variant_id, quantity, title, sku, product_slug,
        unit_price_cents, compare_at_price_cents)
      VALUES (
        ${cartId}, ${variantId}, ${quantity}, ${v.title}, ${v.sku}, ${v.slug},
        ${unitCents}, ${compareAtCents})
      ON CONFLICT (cart_id, variant_id) DO UPDATE SET
        quantity = shop.cart_item.quantity + EXCLUDED.quantity,
        unit_price_cents = EXCLUDED.unit_price_cents,
        compare_at_price_cents = EXCLUDED.compare_at_price_cents`;

    // A product a courier won't carry (0045) joining a cart that already
    // chose a courier: that choice is dropped here, or the cart would keep
    // showing a courier price for a method checkout will no longer offer
    // or accept. Pickup and the Heraklion delivery stay selected.
    if (v.no_courier) {
      await tx`
        UPDATE shop.cart SET shipping_method_id = NULL
         WHERE id = ${cartId} AND shipping_method_id IN (
           SELECT id FROM shop.shipping_method WHERE NOT is_pickup AND NOT heraklion_only
         )`;
    }

    await touch(tx, cartId);
  });
}

/**
 * Whether the cart holds a product a courier won't carry (its category's
 * no_courier, 0045 — gas cartridges). While it does, the only methods that
 * may be offered or selected are store pickup and the Heraklion delivery;
 * completeOrder re-checks the same rule from its own locked item rows.
 */
export async function cartHasNoCourierItem(cartId: string): Promise<boolean> {
  const [row] = await sql<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM shop.cart_item i
        JOIN shop.product_variant v ON v.id = i.variant_id
        JOIN shop.product p ON p.id = v.product_id
        JOIN shop.category c ON c.id = p.category_id
       WHERE i.cart_id = ${cartId} AND c.no_courier
    ) AS found`;
  return row?.found ?? false;
}

export async function updateItemQuantity(cartId: string, itemId: string, quantity: number): Promise<void> {
  // Same authoritative boundary as addItem — a manually-typed quantity
  // reaches this function's argument directly, and a hand-built request
  // could send anything. Reject non-integers outright (NaN, Infinity, and
  // decimals like 2.5, which `quantity <= 0` would let straight through)
  // before applying the existing 0-or-negative-means-remove rule.
  if (!Number.isInteger(quantity)) {
    throw new CartError("Invalid quantity", "invalid_quantity");
  }
  if (quantity <= 0) return removeItem(cartId, itemId);

  await sql.begin(async (tx: Tx) => {
    const [row] = await tx<
      {
        stock_quantity: number;
        allow_backorder: boolean;
        length_step_cm: number | null;
        length_min_cm: number | null;
        length_max_cm: number | null;
      }[]
    >`
      SELECT v.stock_quantity, v.allow_backorder, p.length_step_cm, p.length_min_cm, p.length_max_cm
        FROM shop.cart_item i
        JOIN shop.product_variant v ON v.id = i.variant_id
        JOIN shop.product p ON p.id = v.product_id
       WHERE i.id = ${itemId} AND i.cart_id = ${cartId}`;

    if (!row) throw new CartError("Line item not found", "not_found");
    assertLengthInRange(quantity, row);
    if (!isQuantityAvailable(quantity, row.stock_quantity, row.allow_backorder)) {
      throw new CartError("Not enough stock", "insufficient_inventory");
    }

    await tx`UPDATE shop.cart_item SET quantity = ${quantity} WHERE id = ${itemId} AND cart_id = ${cartId}`;
    await touch(tx, cartId);
  });
}

export async function removeItem(cartId: string, itemId: string): Promise<void> {
  await sql`DELETE FROM shop.cart_item WHERE id = ${itemId} AND cart_id = ${cartId}`;
  await touch(sql, cartId);
}

/**
 * Validates and applies a discount code. Every rule that could reject a code
 * is checked here rather than trusted from a stored flag: active, within its
 * date window, under its redemption cap, and above its minimum subtotal.
 *
 * `customerId` (the caller's own session, not anything client-supplied) gates
 * a loyalty coupon (owner_customer_id set — see 0025 migration) to the
 * customer it was issued to. A mismatch reads back as "unknown code", same
 * as a code that doesn't exist at all — never confirms a private code's
 * existence to anyone probing for one.
 */
export async function applyDiscount(cartId: string, code: string, customerId: string | null): Promise<void> {
  const [d] = await sql<
    {
      id: string;
      min_subtotal_cents: number;
      is_active: boolean;
      starts_at: Date | null;
      ends_at: Date | null;
      max_redemptions: number | null;
      redemption_count: number;
      owner_customer_id: string | null;
    }[]
  >`SELECT id, min_subtotal_cents, is_active, starts_at, ends_at,
           max_redemptions, redemption_count, owner_customer_id
      FROM shop.discount WHERE lower(code) = lower(${code.trim()})`;

  if (!d || !d.is_active) throw new CartError("Unknown code", "invalid_code");
  if (d.owner_customer_id && d.owner_customer_id !== customerId) {
    throw new CartError("Unknown code", "invalid_code");
  }

  const now = Date.now();
  if (d.starts_at && new Date(d.starts_at).getTime() > now) throw new CartError("Not started", "invalid_code");
  if (d.ends_at && new Date(d.ends_at).getTime() < now) throw new CartError("Expired", "expired_code");
  if (d.max_redemptions != null && d.redemption_count >= d.max_redemptions) {
    throw new CartError("Fully redeemed", "used_code");
  }

  const [{ subtotal }] = await sql<{ subtotal: number }[]>`
    SELECT COALESCE(SUM(unit_price_cents * quantity), 0)::int AS subtotal
      FROM shop.cart_item WHERE cart_id = ${cartId}`;
  if (subtotal < d.min_subtotal_cents) throw new CartError("Below minimum", "min_subtotal");

  await sql`UPDATE shop.cart SET discount_id = ${d.id} WHERE id = ${cartId}`;
}

/**
 * Clears the cart's discount. The code is checked against what is actually
 * applied: a stale tab showing an older code must not be able to remove a
 * newer one the customer has since entered.
 */
export async function removeDiscount(cartId: string, code?: string): Promise<void> {
  if (!code) {
    await sql`UPDATE shop.cart SET discount_id = NULL WHERE id = ${cartId}`;
    return;
  }
  await sql`
    UPDATE shop.cart c SET discount_id = NULL
      FROM shop.discount d
     WHERE c.id = ${cartId} AND d.id = c.discount_id AND lower(d.code) = lower(${code.trim()})`;
}

export async function setCartEmail(cartId: string, email: string): Promise<void> {
  await sql`UPDATE shop.cart SET email = ${email} WHERE id = ${cartId}`;
}

export async function setCartAddresses(
  cartId: string,
  shipping: AddressJson,
  billing: AddressJson
): Promise<void> {
  // If a heraklion_only method was already selected and the new address no
  // longer qualifies, its shipping_method_id must not silently survive the
  // address change: getCart()'s own computeTotals joins whatever method is
  // still referenced here, so leaving it in place would show a stale
  // Heraklion price (possibly "Δωρεάν") on the cart/order-summary for an
  // address that no longer earns it — a display-only version of the same
  // issue setShippingMethod/completeOrder already block at selection and
  // order-placement time, not something a customer could actually be
  // charged, but the cart total should never show a number checkout would
  // then refuse to honour. The client's own selectedShippingId already
  // resets on every address save (CheckoutForm's attemptDetailsSave); this
  // is that same reset applied to the source of truth it was missing from.
  await sql`
    UPDATE shop.cart
       SET shipping_address = ${sql.json(shipping)}, billing_address = ${sql.json(billing)},
           shipping_method_id = CASE
             WHEN ${!isHeraklionAddress(shipping)} AND shipping_method_id IN (
               SELECT id FROM shop.shipping_method WHERE heraklion_only
             ) THEN NULL
             ELSE shipping_method_id
           END
     WHERE id = ${cartId}`;
}

export async function setShippingMethod(cartId: string, methodId: string): Promise<void> {
  const [m] = await sql<{ id: string; heraklion_only: boolean; is_pickup: boolean }[]>`
    SELECT id, heraklion_only, is_pickup FROM shop.shipping_method WHERE id = ${methodId} AND is_active`;
  if (!m) throw new CartError("Unknown shipping method", "not_found");

  // Same reasoning as the Heraklion check below: a courier is left out of
  // the list for a cart holding a product it won't carry (0045), and is
  // refused here too for a request built by hand.
  if (!m.is_pickup && !m.heraklion_only && (await cartHasNoCourierItem(cartId))) {
    throw new CartError("Shipping method not available for this cart", "not_found");
  }

  // Server-authoritative eligibility check — getShippingOptionsForCart
  // already filters the Heraklion-only method out of the list for a
  // non-Heraklion address, but that only stops it from being *offered*.
  // This Server Action's `methodId` argument is a public endpoint like any
  // other, so a request built by hand rather than through the rendered UI
  // must be re-checked against the cart's own saved address here, or a
  // customer could select a Heraklion price for an Athens delivery.
  if (m.heraklion_only) {
    const [cart] = await sql<{ shipping_address: { city?: string | null; postal_code?: string | null } | null }[]>`
      SELECT shipping_address FROM shop.cart WHERE id = ${cartId}`;
    if (!isHeraklionAddress(cart?.shipping_address ?? null)) {
      throw new CartError("Shipping method not available for this address", "not_found");
    }
  }

  await sql`UPDATE shop.cart SET shipping_method_id = ${methodId} WHERE id = ${cartId}`;
}

/**
 * Tax document details. These are real typed columns now; under Medusa they
 * were smuggled through `cart.metadata`, which meant switching back to
 * "receipt" had to send explicit nulls because a metadata POST merged rather
 * than replaced — a real bug that class of storage invited. A plain UPDATE
 * cannot have that problem.
 */
export async function setTaxDocument(
  cartId: string,
  details:
    | { type: "receipt" }
    | { type: "invoice"; companyName: string; afm: string; doy: string; activity: string }
): Promise<void> {
  if (details.type === "receipt") {
    await sql`
      UPDATE shop.cart
         SET tax_document_type = 'receipt', invoice_company_name = NULL,
             invoice_afm = NULL, invoice_doy = NULL, invoice_activity = NULL
       WHERE id = ${cartId}`;
    return;
  }
  await sql`
    UPDATE shop.cart
       SET tax_document_type = 'invoice',
           invoice_company_name = ${details.companyName},
           invoice_afm = ${details.afm},
           invoice_doy = ${details.doy},
           invoice_activity = ${details.activity}
     WHERE id = ${cartId}`;
}

// Keeps `updated_at` honest when only child rows changed, so abandoned-cart
// reporting later measures real inactivity rather than cart creation time.
async function touch(conn: typeof sql | Tx, cartId: string): Promise<void> {
  await conn`UPDATE shop.cart SET updated_at = now() WHERE id = ${cartId}`;
}
