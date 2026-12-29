-- 0058 — what customers search for (owner, 2026-12-29), for Admin → Στατιστικά.
--
-- One row per search term per day, with counters: no visitor, session or IP
-- is stored, so there is nothing personal here and no consent is needed.
-- Written once per finished search by app/api/search/log/route.ts (never per
-- keystroke), which also caps the distinct terms a day can hold.
-- Additive only: one new table, nothing existing changes.
CREATE TABLE IF NOT EXISTS shop.search_term_daily (
  day       date NOT NULL,             -- Europe/Athens
  term      text NOT NULL,             -- normalized (normalizeSearchText): groups accents/case
  label     text NOT NULL,             -- as last typed, for display
  searches  int  NOT NULL DEFAULT 0,
  opened    int  NOT NULL DEFAULT 0,   -- of those, a suggested product was opened
  results   int  NOT NULL DEFAULT 0,   -- products found the last time
  PRIMARY KEY (day, term)
);
ALTER TABLE shop.search_term_daily ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE shop.search_term_daily IS 'Anonymous daily counters of storefront search terms (app/api/search/log/route.ts).';
