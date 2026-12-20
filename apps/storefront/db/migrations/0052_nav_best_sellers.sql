-- 0052 — «Best sellers» as a menu destination (owner, 2026-12-20).
-- A fixed route like «Προσφορές» and «Νέες αφίξεις»: /best-sellers,
-- resolved in lib/data/navigation.ts, so it carries no value. The owner put
-- it in the header in place of ΝΕΕΣ ΑΦΙΞΕΙΣ (desktop bar and mobile drawer).
ALTER TABLE shop.nav_item DROP CONSTRAINT IF EXISTS nav_item_destination_type_check;
ALTER TABLE shop.nav_item ADD CONSTRAINT nav_item_destination_type_check CHECK (destination_type IN
  ('category', 'collection', 'product', 'new_arrivals', 'sale', 'best_sellers', 'custom'));

ALTER TABLE shop.nav_item DROP CONSTRAINT IF EXISTS nav_item_value_required;
ALTER TABLE shop.nav_item ADD CONSTRAINT nav_item_value_required CHECK (
  (destination_type IN ('new_arrivals', 'sale', 'best_sellers') AND destination_value IS NULL)
  OR (destination_type NOT IN ('new_arrivals', 'sale', 'best_sellers')
      AND destination_value IS NOT NULL AND length(trim(destination_value)) > 0)
);
