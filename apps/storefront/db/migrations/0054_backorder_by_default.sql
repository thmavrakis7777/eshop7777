-- 0054 — «Κατόπιν παραγγελίας» is the rule, not the exception (owner, 2026-12-20).
-- When a product runs out it is shown «Κατόπιν παραγγελίας» (delivery 5-7
-- εργάσιμες, lib/stock.ts) instead of «Εξαντλήθηκε», and an order holding such
-- a product can only be paid by αντικαταβολή (lib/db/checkout.ts). The owner
-- unticks the box on a product that will not come back, to show «Εξαντλήθηκε».
--
-- Every existing variant switches on (0036 made it a per-product tick, off by
-- default); new products and variants start ticked.
ALTER TABLE shop.product_variant ALTER COLUMN allow_backorder SET DEFAULT true;
UPDATE shop.product_variant SET allow_backorder = true WHERE NOT allow_backorder;
