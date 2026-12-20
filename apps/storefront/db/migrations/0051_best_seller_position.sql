-- 0051 — the owner's order of the Best sellers (owner, 2026-12-20).
-- Set in Admin → «Σειρά Best Sellers» (drag or ↑/↓). Used by the homepage
-- «Best Sellers» rail, the /best-sellers page's default order and a
-- showcase set to «Best sellers»: placed products by position, then any
-- ticked product without a position A→Z. Only meaningful while the product
-- is ticked (is_best_seller); a stale value on an unticked product is
-- ignored, because every query filters or ranks by is_best_seller first.
ALTER TABLE shop.product ADD COLUMN IF NOT EXISTS best_seller_position int;
COMMENT ON COLUMN shop.product.best_seller_position IS 'Owner''s order among Best sellers (0 = first); NULL = after the placed ones, A→Z.';
