-- 0053 — Diameter for round products (owner, 2026-12-20).
-- Γλαστροθήκες (and later γλάστρες, τηγάνια, κατσαρόλες) are sold by their
-- diameter, which Μήκος × Πλάτος × Ύψος cannot say. When it is set, the
-- product page's «Χαρακτηριστικά» shows «Διάμετρος» and «Ύψος» as their own
-- rows instead of the one «Διαστάσεις» line (components/product/
-- ProductCharacteristics.tsx). NULL for every other product: nothing changes.
ALTER TABLE shop.product ADD COLUMN IF NOT EXISTS diameter_cm numeric
  CHECK (diameter_cm IS NULL OR diameter_cm > 0);
