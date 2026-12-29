import "server-only";
import { sql } from "@/lib/db/client";
import { LIVE_ORDER_PREDICATE } from "@/lib/db/catalog";
import { CHECKOUT_ISSUES, isCheckoutIssue } from "@/lib/checkout-issues";
import { SHOP_TIME_ZONE } from "@/lib/dates";

/**
 * Admin → Στατιστικά. Read only when that page is opened: small grouped
 * reads over our own tables, so visitors who refused cookies count too.
 */
export type SearchTerm = { term: string; searches: number; opened: number; results: number };
export type Insights = {
  searches: number;
  notFoundSearches: number;
  topTerms: SearchTerm[];
  notFound: SearchTerm[];
  /** What stopped people in the checkout, most frequent first. */
  issues: Array<{ code: string; label: string; count: number }>;
  wanted: Array<{ id: string | null; title: string; carts: number; orders: number }>;
  waiting: Array<{ id: string; title: string; people: number }>;
  wishlisted: Array<{ id: string; title: string; people: number }>;
};

const TOP = 20;

export async function getInsights(days: number): Promise<Insights> {
  const since = sql`now() - make_interval(days => ${days})`;
  const firstDay = sql`(now() AT TIME ZONE ${SHOP_TIME_ZONE})::date - ${days - 1}::int`;

  // One row per term over the period. `results` is the latest count, so a
  // word stops being «not found» once it has been searched again and found.
  const terms = sql`
    SELECT term, (array_agg(label ORDER BY day DESC))[1] AS label,
           SUM(searches)::int AS searches, SUM(opened)::int AS opened,
           (array_agg(results ORDER BY day DESC))[1] AS results
      FROM shop.search_term_daily WHERE day >= ${firstDay} GROUP BY term`;
  type TermRow = { label: string; searches: number; opened: number; results: number };

  const [totals, top, notFound, issues, wanted, waiting, wishlisted] = await Promise.all([
    sql<{ searches: number; not_found: number }[]>`
      SELECT COALESCE(SUM(searches), 0)::int AS searches,
             COALESCE(SUM(searches) FILTER (WHERE results = 0), 0)::int AS not_found
        FROM (${terms}) t`,
    sql<TermRow[]>`SELECT * FROM (${terms}) t WHERE results > 0 ORDER BY searches DESC, label LIMIT ${TOP}`,
    sql<TermRow[]>`SELECT * FROM (${terms}) t WHERE results = 0 ORDER BY searches DESC, label LIMIT ${TOP}`,
    sql<{ code: string; count: number }[]>`
      SELECT code, SUM(count)::int AS count FROM shop.checkout_issue_daily
       WHERE day >= ${firstDay} GROUP BY code ORDER BY count DESC, code`,
    // Open carts and placed orders counted apart: an ordered cart is
    // «completed» and its lines are the order's.
    sql<{ id: string | null; title: string; carts: number; orders: number }[]>`
      SELECT p.id, x.title, SUM(x.carts)::int AS carts, SUM(x.orders)::int AS orders
        FROM (
          SELECT i.product_slug AS slug, MAX(i.title) AS title, COUNT(DISTINCT c.id) AS carts, 0 AS orders
            FROM shop.cart c JOIN shop.cart_item i ON i.cart_id = c.id
           WHERE c.status = 'active' AND c.created_at >= ${since} GROUP BY i.product_slug
          UNION ALL
          SELECT i.product_slug, MAX(i.title), 0, COUNT(DISTINCT o.id)
            FROM (SELECT id FROM shop.orders WHERE ${LIVE_ORDER_PREDICATE} AND created_at >= ${since}) o
            JOIN shop.order_item i ON i.order_id = o.id GROUP BY i.product_slug
        ) x LEFT JOIN shop.product p ON p.slug = x.slug
       GROUP BY p.id, x.title ORDER BY SUM(x.carts) + SUM(x.orders) DESC, x.title LIMIT 15`,
    sql<{ id: string; title: string; people: number }[]>`
      SELECT p.id, p.title, COUNT(DISTINCT lower(r.email))::int AS people
        FROM shop.stock_notification_request r
        JOIN shop.product_variant v ON v.id = r.variant_id JOIN shop.product p ON p.id = v.product_id
       WHERE r.notified_at IS NULL GROUP BY p.id, p.title ORDER BY people DESC, p.title LIMIT 15`,
    sql<{ id: string; title: string; people: number }[]>`
      SELECT p.id, p.title, COUNT(*)::int AS people
        FROM shop.wishlist_item w JOIN shop.product p ON p.id = w.product_id
       GROUP BY p.id, p.title ORDER BY people DESC, p.title LIMIT 15`,
  ]);

  const toTerm = (r: TermRow): SearchTerm => ({
    term: r.label, searches: r.searches, opened: r.opened, results: r.results,
  });
  return {
    searches: totals[0]?.searches ?? 0,
    notFoundSearches: totals[0]?.not_found ?? 0,
    topTerms: top.map(toTerm),
    notFound: notFound.map(toTerm),
    issues: issues.flatMap((i) =>
      isCheckoutIssue(i.code) ? [{ code: i.code, label: CHECKOUT_ISSUES[i.code], count: i.count }] : []
    ),
    wanted: [...wanted],
    waiting: [...waiting],
    wishlisted: [...wishlisted],
  };
}
