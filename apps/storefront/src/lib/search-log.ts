import "server-only";
import { sql } from "@/lib/db/client";
import { shopToday } from "@/lib/dates";
import { normalizeSearchText } from "@/lib/search";

// Far above a real day's searches. Stops invented terms from filling the
// table; words already counted today keep counting.
const MAX_TERMS_PER_DAY = 2000;

/** Adds one search to today's counters (shop.search_term_daily, 0058). */
export async function recordSearchTerm(input: { label: string; opened: boolean; results: number }): Promise<void> {
  const day = shopToday();
  const term = normalizeSearchText(input.label);
  if (!term) return;
  await sql`
    INSERT INTO shop.search_term_daily AS t (day, term, label, searches, opened, results)
    SELECT ${day}::date, ${term}::text, ${input.label}::text, 1, ${input.opened ? 1 : 0}::int, ${input.results}::int
     WHERE EXISTS (SELECT 1 FROM shop.search_term_daily WHERE day = ${day}::date AND term = ${term}::text)
        OR (SELECT COUNT(*) FROM shop.search_term_daily WHERE day = ${day}::date) < ${MAX_TERMS_PER_DAY}
    ON CONFLICT (day, term) DO UPDATE
       SET searches = t.searches + 1,
           opened   = t.opened + EXCLUDED.opened,
           results  = EXCLUDED.results,
           label    = EXCLUDED.label`;
}
