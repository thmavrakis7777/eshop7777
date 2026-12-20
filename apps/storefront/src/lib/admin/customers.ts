import "server-only";
import { sql } from "@/lib/db/client";
import { LIVE_ORDER_PREDICATE } from "@/lib/db/catalog";
import { SHOP_TIME_ZONE } from "@/lib/dates";

/**
 * Customer management.
 *
 * Written with GDPR in mind, which here means concrete restraint rather than
 * a banner: the list shows only what is needed to find and contact someone
 * (name, mobile, email), and the detail page never renders a password hash
 * or session token. The contact list export (owner, 2026-12-18) is
 * owner-only and audit-logged, so bulk personal data leaving the system
 * stays a deliberate, recorded act.
 *
 * Every order now leaves a customer row (recordOrderContact in
 * lib/db/checkout.ts), guests included. A guest's orders stay unlinked
 * (customer_id NULL), so "this customer's orders" means linked ones plus
 * unlinked ones with the same email: CUSTOMER_ORDERS below.
 *
 * The owner can delete a customer record (deleteCustomer): orders keep their
 * own copy of the contact details and simply lose the link.
 */

// Orders belonging to customer row c: linked by id, or a guest order (no
// customer_id) placed with the same email.
const CUSTOMER_ORDERS = sql`(o.customer_id = c.id OR (o.customer_id IS NULL AND lower(o.email) = lower(c.email)))`;

// An account is a password or a Google sign-in; a passwordless row with
// neither is a guest who ordered. (Google users used to show as «Επισκέπτης».)
const HAS_ACCOUNT = sql`(c.password_hash IS NOT NULL OR EXISTS (
  SELECT 1 FROM shop.customer_identity i WHERE i.customer_id = c.id))`;

export type AdminCustomerRow = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  hasAccount: boolean;
  marketingConsent: boolean;
  isActive: boolean;
  /** «Δεν παραλαμβάνει» (0055): when the owner marked them, and why. */
  noPickupAt: string | null;
  noPickupNote: string | null;
  orderCount: number;
  totalSpentCents: number;
  lastOrderAt: string | null;
  createdAt: string;
};

export async function listCustomers(filters: { q?: string; page?: number; perPage?: number } = {}): Promise<{
  customers: AdminCustomerRow[];
  total: number;
  page: number;
  perPage: number;
}> {
  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(100, Math.max(10, filters.perPage ?? 25));
  const offset = (page - 1) * perPage;
  const q = filters.q?.trim();

  const rows = (await sql`
    SELECT c.id, c.email, c.first_name, c.last_name,
           COALESCE(NULLIF(c.phone, ''), c.order_phone) AS phone,
           ${HAS_ACCOUNT} AS has_account,
           c.marketing_consent, c.is_active, c.created_at,
           c.no_pickup_at, c.no_pickup_note,
           (SELECT COUNT(*) FROM shop.orders o
             WHERE ${CUSTOMER_ORDERS} AND ${LIVE_ORDER_PREDICATE})::int AS order_count,
           COALESCE((SELECT SUM(o.total_cents) FROM shop.orders o
             WHERE ${CUSTOMER_ORDERS} AND ${LIVE_ORDER_PREDICATE}), 0)::int AS total_spent,
           GREATEST(c.last_order_at, (SELECT MAX(o.created_at) FROM shop.orders o WHERE ${CUSTOMER_ORDERS})) AS last_order_at,
           COUNT(*) OVER () AS total_count
      FROM shop.customer c
     WHERE TRUE
       ${q
         ? sql`AND (c.email ILIKE ${"%" + q + "%"}
                    OR c.first_name ILIKE ${"%" + q + "%"}
                    OR c.last_name ILIKE ${"%" + q + "%"}
                    OR c.phone ILIKE ${"%" + q + "%"}
                    OR c.order_phone ILIKE ${"%" + q.replace(/[\s\-.()]/g, "") + "%"})`
         : sql``}
     ORDER BY GREATEST(c.created_at, c.last_order_at) DESC NULLS LAST
     LIMIT ${perPage} OFFSET ${offset}`) as unknown as Array<{
    id: string; email: string; first_name: string | null; last_name: string | null;
    phone: string | null; has_account: boolean; marketing_consent: boolean;
    is_active: boolean; created_at: Date; order_count: number; total_spent: number;
    last_order_at: Date | null; total_count: string;
    no_pickup_at: Date | null; no_pickup_note: string | null;
  }>;

  return {
    customers: rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: [r.first_name, r.last_name].filter(Boolean).join(" "),
      phone: r.phone,
      hasAccount: r.has_account,
      marketingConsent: r.marketing_consent,
      isActive: r.is_active,
      noPickupAt: r.no_pickup_at ? new Date(r.no_pickup_at).toISOString() : null,
      noPickupNote: r.no_pickup_note,
      orderCount: r.order_count,
      totalSpentCents: r.total_spent,
      lastOrderAt: r.last_order_at ? new Date(r.last_order_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    total: rows.length > 0 ? Number(rows[0].total_count) : 0,
    page,
    perPage,
  };
}

export type AdminCustomerDetail = AdminCustomerRow & {
  /** Shipping address from the latest order (0048), guests included. */
  orderAddress: {
    name: string;
    address1: string;
    address2: string | null;
    city: string;
    postalCode: string;
  } | null;
  addresses: Array<{
    id: string;
    label: string | null;
    name: string;
    address1: string;
    address2: string | null;
    city: string;
    postalCode: string;
    phone: string | null;
    isDefaultShipping: boolean;
  }>;
  orders: Array<{
    id: string;
    orderNumber: number;
    status: string;
    totalCents: number;
    createdAt: string;
  }>;
};

export async function getCustomerDetail(id: string): Promise<AdminCustomerDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;

  // Note the explicit column list — `SELECT *` here would pull password_hash
  // into the render tree, where it has no business being even if unused.
  const rows = (await sql`
    SELECT c.id, c.email, c.first_name, c.last_name,
           COALESCE(NULLIF(c.phone, ''), c.order_phone) AS phone,
           ${HAS_ACCOUNT} AS has_account,
           c.marketing_consent, c.is_active, c.created_at,
           c.no_pickup_at, c.no_pickup_note,
           (SELECT COUNT(*) FROM shop.orders o
             WHERE ${CUSTOMER_ORDERS} AND ${LIVE_ORDER_PREDICATE})::int AS order_count,
           COALESCE((SELECT SUM(o.total_cents) FROM shop.orders o
             WHERE ${CUSTOMER_ORDERS} AND ${LIVE_ORDER_PREDICATE}), 0)::int AS total_spent,
           GREATEST(c.last_order_at, (SELECT MAX(o.created_at) FROM shop.orders o WHERE ${CUSTOMER_ORDERS})) AS last_order_at,
           COALESCE((
             SELECT json_agg(json_build_object(
               'id', a.id, 'label', a.label,
               'name', TRIM(COALESCE(a.first_name,'') || ' ' || COALESCE(a.last_name,'')),
               'address1', a.address_1, 'address2', a.address_2, 'city', a.city,
               'postalCode', a.postal_code, 'phone', a.phone,
               'isDefaultShipping', a.is_default_shipping) ORDER BY a.created_at)
             FROM shop.customer_address a WHERE a.customer_id = c.id), '[]'::json) AS addresses,
           COALESCE((
             SELECT json_agg(json_build_object(
               'id', o.id, 'orderNumber', o.order_number, 'status', o.status,
               'totalCents', o.total_cents, 'createdAt', o.created_at) ORDER BY o.created_at DESC)
             FROM shop.orders o WHERE ${CUSTOMER_ORDERS}), '[]'::json) AS orders,
           c.order_address
      FROM shop.customer c WHERE c.id = ${id}`) as unknown as Array<Record<string, unknown>>;

  const r = rows[0];
  if (!r) return null;

  return {
    id: r.id as string,
    email: r.email as string,
    name: [r.first_name, r.last_name].filter(Boolean).join(" "),
    phone: (r.phone as string) ?? null,
    hasAccount: r.has_account as boolean,
    marketingConsent: r.marketing_consent as boolean,
    isActive: r.is_active as boolean,
    noPickupAt: r.no_pickup_at ? new Date(r.no_pickup_at as string).toISOString() : null,
    noPickupNote: (r.no_pickup_note as string) ?? null,
    orderCount: r.order_count as number,
    totalSpentCents: r.total_spent as number,
    lastOrderAt: r.last_order_at ? new Date(r.last_order_at as string).toISOString() : null,
    createdAt: new Date(r.created_at as string).toISOString(),
    orderAddress: toOrderAddress(r.order_address),
    addresses: r.addresses as AdminCustomerDetail["addresses"],
    orders: (r.orders as AdminCustomerDetail["orders"]).map((o) => ({
      ...o,
      createdAt: new Date(o.createdAt).toISOString(),
    })),
  };
}

function toOrderAddress(raw: unknown): AdminCustomerDetail["orderAddress"] {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
  if (!s("address_1")) return null;
  return {
    name: [s("first_name"), s("last_name")].filter(Boolean).join(" "),
    address1: s("address_1"),
    address2: s("address_2") || null,
    city: s("city"),
    postalCode: s("postal_code"),
  };
}

/** Deactivating blocks login and ends every session immediately. */
export async function setCustomerActive(id: string, isActive: boolean): Promise<void> {
  await sql`UPDATE shop.customer SET is_active = ${isActive} WHERE id = ${id}`;
  if (!isActive) await sql`DELETE FROM shop.customer_session WHERE customer_id = ${id}`;
}

/**
 * «Δεν παραλαμβάνει» (0055). A note (why, which order) is optional; passing
 * marked=false clears both. Later orders from them get a warning in the
 * admin (NO_PICKUP_CUSTOMER in lib/admin/orders.ts) — checkout is not blocked.
 */
export async function setCustomerNoPickup(id: string, marked: boolean, note: string | null): Promise<void> {
  await sql`UPDATE shop.customer
              SET no_pickup_at = ${marked ? sql`now()` : null},
                  no_pickup_note = ${marked ? note : null}
            WHERE id = ${id}`;
}

/**
 * Removes the customer record (owner, 2026-12-20). Their orders stay — the
 * foreign key is ON DELETE SET NULL and every order keeps its own copy of
 * name, email, phone and address — while their account, sign-ins, sessions,
 * saved addresses and wishlist go with them (ON DELETE CASCADE). A new order
 * from the same email creates a fresh row again (recordOrderContact).
 */
export async function deleteCustomer(id: string): Promise<{ email: string } | null> {
  const [row] = await sql<{ email: string }[]>`
    DELETE FROM shop.customer WHERE id = ${id} RETURNING email`;
  return row ?? null;
}

/**
 * Consent can be withdrawn here but never granted — an admin ticking a
 * marketing-consent box on a customer's behalf is precisely what consent
 * rules exist to prevent. Granting happens only through the customer's own
 * action on the storefront.
 */
export async function withdrawMarketingConsent(id: string): Promise<void> {
  await sql`UPDATE shop.customer SET marketing_consent = false WHERE id = ${id}`;
}

export async function getMarketingConsentCount(): Promise<{ consented: number; total: number }> {
  const [r] = await sql<{ consented: number; total: number }[]>`
    SELECT COUNT(*) FILTER (WHERE marketing_consent)::int AS consented,
           COUNT(*)::int AS total
      FROM shop.customer`;
  return r;
}

/**
 * The whole contact list as a spreadsheet (owner, 2026-12-18) — owner-only
 * and audit-logged by the route that calls it (customers/export/route.ts).
 * Semicolon-separated with a UTF-8 BOM: what Excel on a Greek Windows opens
 * straight into columns with Greek letters intact.
 */
export async function exportCustomersCsv(): Promise<{ csv: string; count: number }> {
  const rows = (await sql`
    SELECT c.first_name, c.last_name, c.email,
           COALESCE(NULLIF(c.phone, ''), c.order_phone) AS phone,
           c.order_address, ${HAS_ACCOUNT} AS has_account, c.marketing_consent, c.is_active,
           c.created_at,
           (SELECT COUNT(*) FROM shop.orders o
             WHERE ${CUSTOMER_ORDERS} AND ${LIVE_ORDER_PREDICATE})::int AS order_count,
           COALESCE((SELECT SUM(o.total_cents) FROM shop.orders o
             WHERE ${CUSTOMER_ORDERS} AND ${LIVE_ORDER_PREDICATE}), 0)::int AS total_spent,
           GREATEST(c.last_order_at, (SELECT MAX(o.created_at) FROM shop.orders o WHERE ${CUSTOMER_ORDERS})) AS last_order_at
      FROM shop.customer c
     ORDER BY GREATEST(c.created_at, c.last_order_at) DESC NULLS LAST`) as unknown as Array<{
    first_name: string | null; last_name: string | null; email: string; phone: string | null;
    order_address: Record<string, unknown> | null; has_account: boolean; marketing_consent: boolean;
    is_active: boolean; created_at: Date; order_count: number; total_spent: number;
    last_order_at: Date | null;
  }>;

  const day = (d: Date | null) =>
    d ? new Intl.DateTimeFormat("el-GR", { dateStyle: "short", timeZone: SHOP_TIME_ZONE }).format(new Date(d)) : "";
  // Quote every cell; neutralise a leading = + - @ so a crafted name can't
  // run as a formula when the file is opened in Excel (CSV injection).
  const cell = (v: unknown) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  const header = [
    "Όνομα", "Επώνυμο", "Κινητό", "Email", "Διεύθυνση", "ΤΚ", "Πόλη", "Τύπος",
    "Παραγγελίες", "Σύνολο αγορών (€)", "Τελευταία παραγγελία", "Συγκατάθεση marketing", "Πρώτη καταχώριση",
  ];
  const lines = rows.map((r) => {
    const a = r.order_address ?? {};
    const addr = [a.address_1, a.address_2].filter((x) => typeof x === "string" && x.trim()).join(", ");
    return [
      r.first_name, r.last_name, r.phone, r.email, addr, a.postal_code, a.city,
      r.has_account ? "Λογαριασμός" : "Επισκέπτης",
      r.order_count, (r.total_spent / 100).toFixed(2).replace(".", ","),
      day(r.last_order_at), r.marketing_consent ? "Ναι" : "Όχι", day(r.created_at),
    ].map(cell).join(";");
  });

  return { csv: "﻿" + [header.map(cell).join(";"), ...lines].join("\r\n"), count: rows.length };
}
