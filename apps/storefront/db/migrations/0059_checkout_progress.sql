-- 0059 — where the checkout loses people (owner, 2026-12-29), for
-- Admin → Στατιστικά and «Πορεία πωλήσεων».
--
-- cart.checkout_started_at: the checkout page was opened with this cart.
-- cart.order_id: the order a completed cart became. ON DELETE SET NULL is the
--   point: a test order the owner deletes stops counting as a sale. There
--   were no orders when this was added, so nothing needs filling in.
-- checkout_issue_daily: how often each problem stopped someone, per day.
--   Fixed codes only (lib/checkout-issues.ts), never what was typed.
-- Additive only: apply BEFORE deploying the code that writes them.
ALTER TABLE shop.cart
  ADD COLUMN IF NOT EXISTS checkout_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES shop.orders(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS cart_order_idx ON shop.cart (order_id) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS shop.checkout_issue_daily (
  day   date NOT NULL,             -- Europe/Athens
  code  text NOT NULL,
  count int  NOT NULL DEFAULT 0,
  PRIMARY KEY (day, code)
);
ALTER TABLE shop.checkout_issue_daily ENABLE ROW LEVEL SECURITY;
