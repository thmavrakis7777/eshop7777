import "server-only";
import { sql } from "@/lib/db/client";
import { customerMatches, everyWord, folded, orderMatches, productMatches } from "@/lib/admin/search-sql";
import { searchWords } from "@/lib/admin/search-words";
import { publicImageUrl } from "@/lib/storage/urls";

/**
 * The admin's search-everything box (AdminQuickSearch). A handful of rows
 * per kind, each a direct link; `more` opens the full list with the same
 * search. Screens of the admin itself are matched in the browser.
 */
export type QuickHit = { id: string; href: string; title: string; detail: string | null; imageUrl?: string | null };
export type QuickGroup = { title: string; hits: QuickHit[]; more: string | null };

const LIMIT = 6;

export async function quickSearch(q: string): Promise<QuickGroup[]> {
  if (searchWords(q).length === 0) return [];

  const [products, orders, customers, categories, articles, discounts] = await Promise.all([
    sql<{ id: string; title: string; is_active: boolean; code: string | null; image: string | null }[]>`
      SELECT p.id, p.title, p.is_active,
             (SELECT v.sku FROM shop.product_variant v WHERE v.product_id = p.id
               ORDER BY v.position, v.created_at LIMIT 1) AS code,
             (SELECT i.storage_path FROM shop.product_image i WHERE i.product_id = p.id
               ORDER BY i.position LIMIT 1) AS image
        FROM shop.product p WHERE ${productMatches(q)}
       ORDER BY p.is_active DESC, p.title COLLATE "el-GR-x-icu" LIMIT ${LIMIT + 1}`,
    sql<{ id: string; order_number: number; name: string; email: string }[]>`
      SELECT o.id, o.order_number, o.email,
             btrim(concat_ws(' ', o.shipping_address->>'first_name', o.shipping_address->>'last_name')) AS name
        FROM shop.orders o WHERE ${orderMatches(q)}
       ORDER BY o.created_at DESC LIMIT ${LIMIT + 1}`,
    sql<{ id: string; name: string; email: string; phone: string | null }[]>`
      SELECT c.id, c.email, btrim(concat_ws(' ', c.first_name, c.last_name)) AS name,
             COALESCE(NULLIF(c.phone, ''), c.order_phone) AS phone
        FROM shop.customer c WHERE ${customerMatches(q)}
       ORDER BY c.created_at DESC LIMIT ${LIMIT + 1}`,
    sql<{ id: string; name: string; parent: string | null }[]>`
      SELECT c.id, c.name, parent.name AS parent
        FROM shop.category c LEFT JOIN shop.category parent ON parent.id = c.parent_id
       WHERE ${everyWord(searchWords(q), (w) => sql`${folded(sql`c.name`)} LIKE ${w} OR c.slug ILIKE ${w}`)}
       ORDER BY length(c.name), c.name LIMIT ${LIMIT}`,
    sql<{ id: string; title: string; status: string }[]>`
      SELECT a.id, a.title, a.status FROM shop.journal_article a
       WHERE ${everyWord(searchWords(q), (w) => sql`${folded(sql`a.title`)} LIKE ${w} OR a.slug ILIKE ${w}`)}
       ORDER BY a.updated_at DESC LIMIT ${LIMIT}`,
    sql<{ id: string; code: string; description: string | null }[]>`
      SELECT d.id, d.code, d.description FROM shop.discount d
       WHERE ${everyWord(searchWords(q), (w) => sql`d.code ILIKE ${w} OR ${folded(sql`d.description`)} LIKE ${w}`)}
       ORDER BY d.created_at DESC LIMIT ${LIMIT}`,
  ]);

  const more = (rows: unknown[], path: string) =>
    rows.length > LIMIT ? `${path}?${new URLSearchParams({ q }).toString()}` : null;

  const groups: QuickGroup[] = [
    {
      title: "Παραγγελίες",
      more: more(orders, "/admin/orders"),
      hits: orders.slice(0, LIMIT).map((o) => ({
        id: o.id,
        href: `/admin/orders/${o.id}`,
        title: `#${o.order_number}${o.name ? ` · ${o.name}` : ""}`,
        detail: o.email,
      })),
    },
    {
      title: "Προϊόντα",
      more: more(products, "/admin/products"),
      hits: products.slice(0, LIMIT).map((p) => ({
        id: p.id,
        href: `/admin/products/${p.id}`,
        title: p.title,
        detail: [p.code, p.is_active ? null : "ανενεργό"].filter(Boolean).join(" · ") || null,
        imageUrl: publicImageUrl(p.image),
      })),
    },
    {
      title: "Πελάτες",
      more: more(customers, "/admin/customers"),
      hits: customers.slice(0, LIMIT).map((c) => ({
        id: c.id,
        href: `/admin/customers/${c.id}`,
        title: c.name || c.email,
        detail: [c.phone, c.name ? c.email : null].filter(Boolean).join(" · ") || null,
      })),
    },
    {
      title: "Κατηγορίες",
      more: null,
      hits: categories.map((c) => ({
        id: c.id,
        href: `/admin/categories?${new URLSearchParams({ q: c.name }).toString()}`,
        title: c.name,
        detail: c.parent,
      })),
    },
    {
      title: "Άρθρα",
      more: null,
      hits: articles.map((a) => ({
        id: a.id,
        href: `/admin/journal/${a.id}`,
        title: a.title,
        detail: a.status === "published" ? null : "πρόχειρο",
      })),
    },
    {
      title: "Εκπτώσεις",
      more: null,
      hits: discounts.map((d) => ({ id: d.id, href: "/admin/discounts", title: d.code, detail: d.description })),
    },
  ];
  return groups.filter((g) => g.hits.length > 0);
}
