import "server-only";
import { sql } from "@/lib/db/client";
import { publicImageUrl } from "@/lib/storage/urls";
import { SHOP_TIME_ZONE } from "@/lib/dates";

/**
 * Read model for the two transactional order emails (confirmation,
 * shipment notification) — shared because both need the same product/
 * pricing/address shape, and shipment notification additionally needs the
 * courier/tracking columns already present on the same row.
 *
 * Deliberately its own query rather than reusing lib/db/orders.ts's Order
 * type: that type is shaped for the storefront confirmation page and
 * account dashboard (no SKU, no per-item image, no payment method) — adding
 * all of this email's fields to it would bloat every other consumer.
 */
export type OrderEmailData = {
  id: string;
  orderNumber: number;
  email: string;
  createdAtFormatted: string;
  items: Array<{
    title: string;
    variantTitle: string | null;
    sku: string | null;
    quantity: number;
    // Sold by length: `quantity` is in steps of this many cm (LENGTH_SALES_SPEC.md).
    lengthStepCm: number | null;
    unitPriceCents: number;
    lineTotalCents: number;
    imageUrl: string | null;
    // Units the shop orders in («Κατόπιν παραγγελίας»); 0 for most lines.
    onOrderQuantity: number;
  }>;
  subtotalCents: number;
  discountCents: number;
  discountCode: string | null;
  shippingCents: number;
  shippingMethodName: string | null;
  // Store pickup: the email names the shop, not the customer's address.
  isPickup: boolean;
  // The shop's own «Παράδοση Ηράκλειο» delivery (no courier, no tracking).
  isLocalDelivery: boolean;
  vatCents: number;
  vatRate: number;
  totalCents: number;
  paymentMethod: string;
  shippingAddress: {
    firstName: string | null;
    lastName: string | null;
    addressLine1: string;
    addressLine2: string | null;
    postalCode: string;
    city: string;
    phone: string | null;
  } | null;
  courierName: string | null;
  trackingCode: string | null;
  trackingUrl: string | null;
  loyaltyReward: { code: string; endsAtFormatted: string | null; minSubtotalCents: number } | null;
  // Set only when the customer asked for a Τιμολόγιο; null means Απόδειξη,
  // the default, which the emails don't spell out.
  invoice: { companyName: string; afm: string; doy: string; activity: string } | null;
  // «Σχόλια παραγγελίας» from checkout (e.g. «κουδούνι Παπαδάκης, 2ος»); null if left empty.
  customerNote: string | null;
  // Read by the cancellation email: a paid cash-on-delivery order gets the refund line.
  paymentStatus: string;
};

// Pinned to Greek time: the server runs in UTC, so without timeZone an order
// placed at 17:54 in Heraklion was emailed as «3:54 μ.μ.» (order #1030).
const dateFmt = new Intl.DateTimeFormat("el-GR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: SHOP_TIME_ZONE,
});
const dateOnlyFmt = new Intl.DateTimeFormat("el-GR", { dateStyle: "medium", timeZone: SHOP_TIME_ZONE });

// «5:54 μ.μ.» must never split across lines on a phone: a no-break space
// keeps «μ.μ.» next to the time.
const formatOrderDate = (d: Date) => dateFmt.format(d).replace(/\s(?=[πμ]\.μ\.)/g, " ");

export async function getOrderForEmail(orderId: string): Promise<OrderEmailData | null> {
  const rows = await sql<
    Array<{
      id: string;
      order_number: number;
      email: string;
      created_at: Date;
      subtotal_cents: number;
      discount_cents: number;
      discount_code: string | null;
      shipping_cents: number;
      shipping_method_name: string | null;
      is_pickup: boolean;
      is_local_delivery: boolean;
      vat_cents: number;
      vat_rate: number;
      total_cents: number;
      payment_method: string;
      shipping_address: Record<string, string | null> | null;
      courier_name: string | null;
      tracking_code: string | null;
      tracking_url: string | null;
      loyalty_reward_code: string | null;
      loyalty_reward_ends_at: Date | null;
      loyalty_reward_min_cents: number | null;
      tax_document_type: "receipt" | "invoice";
      invoice_company_name: string | null;
      invoice_afm: string | null;
      invoice_doy: string | null;
      invoice_activity: string | null;
      customer_note: string | null;
      payment_status: string;
      items: Array<{
        title: string;
        variant_title: string | null;
        sku: string | null;
        quantity: number;
        backordered_quantity: number;
        length_step_cm: number | null;
        unit_price_cents: number;
        line_total_cents: number;
        image_path: string | null;
      }>;
    }>
  >`
    SELECT o.id, o.order_number, o.email, o.created_at,
           o.subtotal_cents, o.discount_cents, o.discount_code,
           o.shipping_cents, o.shipping_method_name,
           -- Orders keep only the method's name; match it back to the method.
           EXISTS (SELECT 1 FROM shop.shipping_method sm
                    WHERE sm.is_pickup AND sm.name = o.shipping_method_name) AS is_pickup,
           EXISTS (SELECT 1 FROM shop.shipping_method sm
                    WHERE sm.heraklion_only AND NOT sm.is_pickup
                      AND sm.name = o.shipping_method_name) AS is_local_delivery,
           o.vat_cents, o.vat_rate, o.total_cents, o.payment_method,
           o.shipping_address, o.courier_name, o.tracking_code, o.tracking_url,
           d.code AS loyalty_reward_code, d.ends_at AS loyalty_reward_ends_at,
           d.min_subtotal_cents AS loyalty_reward_min_cents,
           o.tax_document_type, o.invoice_company_name, o.invoice_afm,
           o.invoice_doy, o.invoice_activity, o.customer_note, o.payment_status,
           COALESCE((
             SELECT json_agg(json_build_object(
               'title', i.title, 'variant_title', i.variant_title, 'sku', i.sku,
               'quantity', i.quantity, 'backordered_quantity', i.backordered_quantity,
               'length_step_cm', i.length_step_cm,
               'unit_price_cents', i.unit_price_cents,
               'line_total_cents', i.line_total_cents,
               'image_path', img.storage_path
             ) ORDER BY i.id)
             FROM shop.order_item i
             -- The ordered colour's photo when it has one (0043), else the main.
             LEFT JOIN shop.product_variant ov ON ov.id = i.variant_id
             LEFT JOIN LATERAL (
               SELECT storage_path FROM shop.product_image
                WHERE product_id = i.product_id
                ORDER BY (id = ov.image_id) IS TRUE DESC, position LIMIT 1
             ) img ON true
             WHERE i.order_id = o.id
           ), '[]'::json) AS items
      FROM shop.orders o
      LEFT JOIN shop.discount d ON d.source_order_id = o.id AND d.is_active
     WHERE o.id = ${orderId}`;

  const r = rows[0];
  if (!r) return null;

  return {
    id: r.id,
    orderNumber: r.order_number,
    email: r.email,
    createdAtFormatted: formatOrderDate(new Date(r.created_at)),
    items: r.items.map((i) => ({
      title: i.title,
      variantTitle: i.variant_title,
      sku: i.sku,
      quantity: i.quantity,
      lengthStepCm: i.length_step_cm,
      unitPriceCents: i.unit_price_cents,
      lineTotalCents: i.line_total_cents,
      imageUrl: publicImageUrl(i.image_path),
      onOrderQuantity: i.backordered_quantity,
    })),
    subtotalCents: r.subtotal_cents,
    discountCents: r.discount_cents,
    discountCode: r.discount_code,
    shippingCents: r.shipping_cents,
    shippingMethodName: r.shipping_method_name,
    isPickup: r.is_pickup,
    isLocalDelivery: r.is_local_delivery,
    vatCents: r.vat_cents,
    vatRate: Number(r.vat_rate),
    totalCents: r.total_cents,
    paymentMethod: r.payment_method,
    shippingAddress: r.shipping_address
      ? {
          firstName: r.shipping_address.first_name ?? null,
          lastName: r.shipping_address.last_name ?? null,
          addressLine1: r.shipping_address.address_1 ?? "",
          addressLine2: r.shipping_address.address_2 ?? null,
          postalCode: r.shipping_address.postal_code ?? "",
          city: r.shipping_address.city ?? "",
          phone: r.shipping_address.phone ?? null,
        }
      : null,
    courierName: r.courier_name,
    trackingCode: r.tracking_code,
    trackingUrl: r.tracking_url,
    loyaltyReward: r.loyalty_reward_code
      ? {
          code: r.loyalty_reward_code,
          endsAtFormatted: r.loyalty_reward_ends_at ? dateOnlyFmt.format(new Date(r.loyalty_reward_ends_at)) : null,
          minSubtotalCents: r.loyalty_reward_min_cents ?? 0,
        }
      : null,
    invoice:
      r.tax_document_type === "invoice"
        ? {
            companyName: r.invoice_company_name ?? "",
            afm: r.invoice_afm ?? "",
            doy: r.invoice_doy ?? "",
            activity: r.invoice_activity ?? "",
          }
        : null,
    customerNote: r.customer_note,
    paymentStatus: r.payment_status,
  };
}

export async function markConfirmationEmailSent(orderId: string): Promise<void> {
  await sql`UPDATE shop.orders SET confirmation_email_sent_at = now() WHERE id = ${orderId}`;
  await sql`
    INSERT INTO shop.order_event (order_id, type, note)
    VALUES (${orderId}, 'email_confirmation', 'Στάλθηκε email επιβεβαίωσης παραγγελίας')`;
}
