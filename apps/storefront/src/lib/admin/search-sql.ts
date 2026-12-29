import "server-only";
import { sql } from "@/lib/db/client";
import { searchWords } from "@/lib/admin/search-words";

/**
 * The admin's text search, in one place: products, stock, orders, customers
 * and the quick search all match the same way. Every typed word must appear
 * somewhere, in any order, accents and case ignored — «παπαδοπουλος γιωργος»
 * finds «Γιώργος Παπαδόπουλος». Plain contains-matching, never the
 * storefront's fuzzy ranking: an operator wants the list to narrow
 * predictably, not to guess.
 */
type Fragment = ReturnType<typeof sql>;

/** A column folded the way normalizeSearchText folds the query. */
export const folded = (column: Fragment): Fragment =>
  sql`translate(lower(COALESCE(${column}, '')), 'άέήίόύώΐΰϊϋς', 'αεηιουωιυιυσ')`;

/** `%word%`, with the LIKE wildcards a person might type taken literally. */
export const contains = (word: string): string => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

/** AND over the words; `match` says where one word may be found. */
export function everyWord(words: string[], match: (pattern: string) => Fragment): Fragment {
  return words.reduce<Fragment>((all, w) => sql`${all} AND (${match(contains(w))})`, sql`TRUE`);
}

/** Phone digits of a search («694 123 4567», «+30694…»), or null if it isn't one. */
export function phoneDigits(q: string | undefined): string | null {
  const compact = (q ?? "").replace(/[\s\-.()/]/g, "").replace(/^(\+|00)30(?=\d{6})/, "");
  return /^\d{6,}$/.test(compact) ? compact : null;
}

export const digitsOf = (column: Fragment): Fragment =>
  sql`regexp_replace(COALESCE(${column}, ''), '\\D', '', 'g')`;

/** Products: title, brand, slug, internal code, and any variant's code or barcode. Alias p. */
export const productMatches = (q: string | undefined): Fragment =>
  everyWord(searchWords(q), (w) => sql`
    ${folded(sql`p.title`)} LIKE ${w} OR ${folded(sql`p.brand`)} LIKE ${w}
    OR p.slug ILIKE ${w} OR p.internal_code ILIKE ${w}
    OR EXISTS (SELECT 1 FROM shop.product_variant sv
                WHERE sv.product_id = p.id AND (sv.sku ILIKE ${w} OR sv.ean LIKE ${w}))`);

/** Orders: number («1031», «#1031»), phone, email or name. Alias o. */
export function orderMatches(q: string): Fragment {
  const number = /^#?(\d{1,6})$/.exec(q.trim());
  if (number) return sql`o.order_number = ${Number(number[1])}`;
  const phone = phoneDigits(q);
  if (phone) {
    return sql`(${digitsOf(sql`o.phone`)} LIKE ${contains(phone)}
             OR ${digitsOf(sql`o.shipping_address->>'phone'`)} LIKE ${contains(phone)})`;
  }
  return everyWord(searchWords(q), (w) => sql`
    lower(o.email) LIKE ${w}
    OR ${folded(sql`o.shipping_address->>'first_name'`)} LIKE ${w}
    OR ${folded(sql`o.shipping_address->>'last_name'`)} LIKE ${w}
    OR ${folded(sql`o.invoice_company_name`)} LIKE ${w}`);
}

/** Customers: phone, email or name. Alias c. */
export function customerMatches(q: string): Fragment {
  const phone = phoneDigits(q);
  if (phone) {
    return sql`(${digitsOf(sql`c.phone`)} LIKE ${contains(phone)}
             OR ${digitsOf(sql`c.order_phone`)} LIKE ${contains(phone)})`;
  }
  return everyWord(searchWords(q), (w) => sql`
    lower(c.email) LIKE ${w} OR ${folded(sql`c.first_name`)} LIKE ${w} OR ${folded(sql`c.last_name`)} LIKE ${w}
    OR c.phone LIKE ${w} OR c.order_phone LIKE ${w}`);
}
