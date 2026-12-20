-- 0050 — monthly Google Places call counter (owner, 2026-12-20).
-- The owner's guarantee that address suggestions stay inside Google's free
-- monthly usage caps (10,000 per SKU). Google's own per-day quotas for
-- Places API (New) are not adjustable on this account, so the cap lives
-- here: lib/actions/address-autocomplete.ts increments the row for the
-- current month before every Google call and stops calling once the cap is
-- reached, until the first of the next month. Not shop.rate_limit: that
-- table's rows are pruned after a day, which would reset the count.
CREATE TABLE IF NOT EXISTS shop.places_monthly_usage (
  sku    text NOT NULL,           -- 'autocomplete' | 'details'
  month  date NOT NULL,           -- first day of the month, US Pacific (Google's reset)
  count  int  NOT NULL DEFAULT 0,
  PRIMARY KEY (sku, month)
);
COMMENT ON TABLE shop.places_monthly_usage IS 'Google Places calls per month, capped below the free tier (lib/actions/address-autocomplete.ts).';
