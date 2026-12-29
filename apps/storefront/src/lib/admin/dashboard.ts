import "server-only";
import { sql } from "@/lib/db/client";
import { LIVE_ORDER_PREDICATE } from "@/lib/db/catalog";

/**
 * Dashboard metrics.
 *
 * ONE round trip for every headline figure. The brief's warning — "do not
 * create expensive analytics queries on every page load" — is taken
 * literally: this is a single statement of scalar subqueries, each backed by
 * an index (orders(created_at), orders(status),
 * product_variant(stock_quantity) partial WHERE <= 5).
 *
 * Deliberately NOT cached with unstable_cache. An operator refreshing the
 * dashboard after taking an order needs to see it; a stale "today's sales"
 * figure is worse than a 20ms query. Revisit only if the orders table grows
 * to where these subqueries stop being trivial.
 */

export type DashboardMetrics = {
  salesTodayCents: number;
  ordersToday: number;
  ordersThisWeek: number;
  revenueThisWeekCents: number;
  revenueThisMonthCents: number;
  averageOrderValueCents: number;
  unitsSoldThisMonth: number;
  pendingOrders: number;
  lowStockCount: number;
  outOfStockCount: number;
  newCustomersThisWeek: number;
  totalProducts: number;
  activeProducts: number;
};

// Cancelled orders are excluded from every money figure — counting revenue
// the store will never receive is the kind of flattering-but-wrong number a
// dashboard exists to avoid. Shared with lib/admin/customers.ts — see
// LIVE_ORDER_PREDICATE in lib/db/catalog.ts.
const LIVE = LIVE_ORDER_PREDICATE;

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const [m] = await sql<
    {
      sales_today: string;
      orders_today: string;
      orders_this_week: string;
      revenue_this_week: string;
      revenue_this_month: string;
      aov: string;
      units_this_month: string;
      pending_orders: string;
      low_stock: string;
      out_of_stock: string;
      new_customers_week: string;
      total_products: string;
      active_products: string;
    }[]
  >`
    SELECT
      (SELECT COALESCE(SUM(total_cents), 0) FROM shop.orders
        WHERE ${LIVE} AND created_at >= date_trunc('day', now()))          AS sales_today,
      (SELECT COUNT(*) FROM shop.orders
        WHERE ${LIVE} AND created_at >= date_trunc('day', now()))          AS orders_today,
      (SELECT COUNT(*) FROM shop.orders
        WHERE ${LIVE} AND created_at >= now() - interval '7 days')         AS orders_this_week,
      (SELECT COALESCE(SUM(total_cents), 0) FROM shop.orders
        WHERE ${LIVE} AND created_at >= now() - interval '7 days')         AS revenue_this_week,
      (SELECT COALESCE(SUM(total_cents), 0) FROM shop.orders
        WHERE ${LIVE} AND created_at >= date_trunc('month', now()))        AS revenue_this_month,
      (SELECT COALESCE(AVG(total_cents), 0)::bigint FROM shop.orders
        WHERE ${LIVE} AND created_at >= now() - interval '30 days')        AS aov,
      (SELECT COALESCE(SUM(i.quantity), 0) FROM shop.order_item i
         JOIN shop.orders o ON o.id = i.order_id
        WHERE ${LIVE} AND o.created_at >= date_trunc('month', now())) AS units_this_month,
      (SELECT COUNT(*) FROM shop.orders WHERE status = 'pending')          AS pending_orders,
      (SELECT COUNT(*) FROM shop.product_variant
        WHERE is_active AND NOT allow_backorder
          AND stock_quantity > 0 AND stock_quantity <= 5)                  AS low_stock,
      (SELECT COUNT(*) FROM shop.product_variant
        WHERE is_active AND NOT allow_backorder AND stock_quantity <= 0)   AS out_of_stock,
      (SELECT COUNT(*) FROM shop.customer
        WHERE created_at >= now() - interval '7 days')                     AS new_customers_week,
      (SELECT COUNT(*) FROM shop.product)                                  AS total_products,
      (SELECT COUNT(*) FROM shop.product WHERE is_active)                  AS active_products`;

  const n = (v: string) => Number(v ?? 0);
  return {
    salesTodayCents: n(m.sales_today),
    ordersToday: n(m.orders_today),
    ordersThisWeek: n(m.orders_this_week),
    revenueThisWeekCents: n(m.revenue_this_week),
    revenueThisMonthCents: n(m.revenue_this_month),
    averageOrderValueCents: n(m.aov),
    unitsSoldThisMonth: n(m.units_this_month),
    pendingOrders: n(m.pending_orders),
    lowStockCount: n(m.low_stock),
    outOfStockCount: n(m.out_of_stock),
    newCustomersThisWeek: n(m.new_customers_week),
    totalProducts: n(m.total_products),
    activeProducts: n(m.active_products),
  };
}

export type RecentOrder = {
  id: string;
  orderNumber: number;
  email: string;
  totalCents: number;
  status: string;
  paymentStatus: string;
  createdAt: string;
};

export async function getRecentOrders(limit = 8): Promise<RecentOrder[]> {
  const rows = await sql<
    {
      id: string;
      order_number: number;
      email: string;
      total_cents: number;
      status: string;
      payment_status: string;
      created_at: Date;
    }[]
  >`SELECT id, order_number, email, total_cents, status, payment_status, created_at
      FROM shop.orders ORDER BY created_at DESC LIMIT ${limit}`;

  return rows.map((r) => ({
    id: r.id,
    orderNumber: r.order_number,
    email: r.email,
    totalCents: r.total_cents,
    status: r.status,
    paymentStatus: r.payment_status,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export type BestSeller = { slug: string; title: string; unitsSold: number; revenueCents: number };

/**
 * Real best-sellers, computed from actual order lines. Until orders exist
 * this correctly returns nothing — the storefront's "Recommended" rail stays
 * an honest curated slice rather than a fabricated popularity ranking, and
 * this is the query that will eventually make it real.
 */
export async function getBestSellers(limit = 5): Promise<BestSeller[]> {
  const rows = await sql<
    { slug: string; title: string; units: string; revenue: string }[]
  >`SELECT COALESCE(i.product_slug, '') AS slug, i.title,
           SUM(i.quantity)::text AS units, SUM(i.line_total_cents)::text AS revenue
      FROM shop.order_item i
      JOIN shop.orders o ON o.id = i.order_id
     WHERE ${LIVE} AND o.created_at >= now() - interval '90 days'
     GROUP BY i.product_slug, i.title
     ORDER BY SUM(i.quantity) DESC
     LIMIT ${limit}`;

  return rows.map((r) => ({
    slug: r.slug,
    title: r.title,
    unitsSold: Number(r.units),
    revenueCents: Number(r.revenue),
  }));
}

/**
 * One row per VARIANT, so a colour product can appear several times —
 * `variantTitle` (null for "Default") says which colour the number is for.
 */
export type LowStockItem = { sku: string; title: string; variantTitle: string | null; slug: string; stock: number };

export async function getLowStockItems(limit = 8): Promise<LowStockItem[]> {
  const rows = await sql<
    { sku: string; title: string; variant_title: string; slug: string; stock_quantity: number }[]
  >`SELECT v.sku, p.title, v.title AS variant_title, p.slug, v.stock_quantity
      FROM shop.product_variant v
      JOIN shop.product p ON p.id = v.product_id
     WHERE v.is_active AND p.is_active AND NOT v.allow_backorder AND v.stock_quantity <= 5
     ORDER BY v.stock_quantity, p.title COLLATE "el-GR-x-icu"
     LIMIT ${limit}`;

  return rows.map((r) => ({
    sku: r.sku,
    title: r.title,
    variantTitle: r.variant_title && r.variant_title !== "Default" ? r.variant_title : null,
    slug: r.slug,
    stock: r.stock_quantity,
  }));
}

/**
 * «Πορεία πωλήσεων» (owner, 2026-12-18, extended 2026-12-29): where visitors
 * drop out between putting something in the cart and placing the order.
 * Built on our own cart and order rows, not on Google Analytics, so it counts
 * every visitor, cookies accepted or not.
 *
 * Counts carts created in the last `days` days that hold (or sold) a
 * product, each by the furthest step it reached; a step counts everyone who
 * got at least that far, so the bars only shrink. Left out:
 *  - completed carts whose order was deleted: the owner's test orders;
 *  - 'abandoned' carts: a guest cart merged into the customer's own at
 *    sign-in, so the same shopping is already counted there.
 * Carts touched in the last hour are not «stopped»: that visitor may still
 * be shopping.
 */
export type FunnelStage = "cart" | "checkout" | "email" | "address" | "shipping" | "completed";
const STAGES: FunnelStage[] = ["cart", "checkout", "email", "address", "shipping", "completed"];

export type SalesFunnel = {
  days: number;
  /** Everyone who reached at least this step. */
  reached: Record<FunnelStage, number>;
  /** Carts that got this far and no further, and what they held. */
  stopped: Array<{ stage: Exclude<FunnelStage, "completed">; carts: number; valueCents: number }>;
  /** When opening the checkout page began to be recorded, if that is inside
   *  the period: before it, only those who gave an email are known to have. */
  checkoutTrackedSince: string | null;
  checkoutTracked: boolean;
  stuckProducts: Array<{ title: string; slug: string | null; carts: number; atCheckout: number }>;
  orderSources: Array<{ source: string | null; orders: number }>;
};

export async function getSalesFunnel(days: number): Promise<SalesFunnel> {
  const since = sql`now() - make_interval(days => ${days})`;
  const rows = (await sql`
    WITH carts AS (
      SELECT c.*, (SELECT SUM(i.unit_price_cents * i.quantity) FROM shop.cart_item i WHERE i.cart_id = c.id) AS value
        FROM shop.cart c
       WHERE c.created_at >= ${since}
         AND (c.status = 'active' OR (c.status = 'completed' AND c.order_id IS NOT NULL))
    ), staged AS (
      SELECT value, updated_at < now() - interval '1 hour' AS idle,
             CASE WHEN status = 'completed' THEN 'completed'
                  WHEN email IS NOT NULL AND shipping_address IS NOT NULL AND shipping_method_id IS NOT NULL THEN 'shipping'
                  WHEN email IS NOT NULL AND shipping_address IS NOT NULL THEN 'address'
                  WHEN email IS NOT NULL THEN 'email'
                  WHEN checkout_started_at IS NOT NULL OR shipping_address IS NOT NULL THEN 'checkout'
                  ELSE 'cart' END AS stage
        FROM carts WHERE status = 'completed' OR value IS NOT NULL
    )
    SELECT stage, COUNT(*)::int AS carts, COUNT(*) FILTER (WHERE idle)::int AS idle_carts,
           COALESCE(SUM(value) FILTER (WHERE idle), 0)::int AS idle_value
      FROM staged GROUP BY stage`) as unknown as Array<{
    stage: FunnelStage; carts: number; idle_carts: number; idle_value: number;
  }>;
  const byStage = new Map(rows.map((r) => [r.stage, r]));
  const reached = {} as Record<FunnelStage, number>;
  let soFar = 0;
  for (const stage of [...STAGES].reverse()) {
    soFar += byStage.get(stage)?.carts ?? 0;
    reached[stage] = soFar;
  }

  const [tracking] = (await sql`
    SELECT MIN(checkout_started_at) AS first, MIN(checkout_started_at) > ${since} AS recent
      FROM shop.cart`) as unknown as Array<{ first: Date | null; recent: boolean | null }>;

  const stuck = (await sql`
    SELECT MAX(i.title) AS title, i.product_slug AS slug,
           COUNT(DISTINCT c.id)::int AS carts,
           COUNT(DISTINCT c.id) FILTER (WHERE c.email IS NOT NULL OR c.checkout_started_at IS NOT NULL)::int AS at_checkout
      FROM shop.cart c
      JOIN shop.cart_item i ON i.cart_id = c.id
     WHERE c.status = 'active'
       AND c.created_at >= ${since}
       AND c.updated_at < now() - interval '1 hour'
     GROUP BY i.product_slug
     ORDER BY carts DESC, at_checkout DESC, title
     LIMIT 8`) as unknown as Array<{ title: string; slug: string | null; carts: number; at_checkout: number }>;

  const sources = (await sql`
    SELECT o.source, COUNT(*)::int AS orders
      FROM shop.orders o
     WHERE o.created_at >= ${since} AND ${LIVE_ORDER_PREDICATE}
     GROUP BY o.source
     ORDER BY orders DESC`) as unknown as Array<{ source: string | null; orders: number }>;

  return {
    days,
    reached,
    stopped: STAGES.flatMap((stage) =>
      stage === "completed"
        ? []
        : [{ stage, carts: byStage.get(stage)?.idle_carts ?? 0, valueCents: byStage.get(stage)?.idle_value ?? 0 }]
    ),
    checkoutTracked: tracking?.first != null,
    checkoutTrackedSince: tracking?.first && tracking.recent ? new Date(tracking.first).toISOString() : null,
    stuckProducts: stuck.map((s) => ({ title: s.title, slug: s.slug, carts: s.carts, atCheckout: s.at_checkout })),
    orderSources: sources,
  };
}
