-- 0057 — «Εμφάνιση και σε άλλες υποκατηγορίες» (owner, 2026-12-28): one
-- product listed on more than one category page, e.g. a hanging planter stand
-- in both «Βάσεις Κρεμαστές» and «Βάσεις για Ζαρντινιέρες».
--
-- shop.product.category_id stays the product's one real category: its
-- breadcrumb, related products and shipping rules follow that alone. A row
-- here only adds the product to another category's listing (and to the pages
-- above it). shop.category_secondary_parent does the same for a whole
-- subcategory, which is too coarse when only some of its products belong.
--
-- Additive only: no rows = nothing changes.
CREATE TABLE IF NOT EXISTS shop.product_extra_category (
  product_id  uuid NOT NULL REFERENCES shop.product(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES shop.category(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, category_id)
);

CREATE INDEX IF NOT EXISTS product_extra_category_category_idx
  ON shop.product_extra_category (category_id);

-- Same lock-down as every other shop table (0001_init.sql).
ALTER TABLE shop.product_extra_category ENABLE ROW LEVEL SECURITY;
