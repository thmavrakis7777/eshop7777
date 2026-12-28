-- 0056 — Welcome coupon for newsletter signup (owner, 2026-12-28): 5€ off one
-- order from 60€, valid 30 days, one per email address.
--
-- The coupon is an ordinary shop.discount row (max_redemptions = 1); these
-- columns only tie it to the subscriber it was emailed to.
-- welcome_coupon_issued_at is the "one per email, ever" guard: it survives an
-- unsubscribe/resubscribe, and the deletion of the discount row itself.
-- Additive only: two nullable columns, nothing existing changes.
ALTER TABLE shop.newsletter_subscriber
  ADD COLUMN IF NOT EXISTS welcome_discount_id      uuid REFERENCES shop.discount(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS welcome_coupon_issued_at timestamptz;

CREATE INDEX IF NOT EXISTS newsletter_subscriber_welcome_discount_idx
  ON shop.newsletter_subscriber (welcome_discount_id) WHERE welcome_discount_id IS NOT NULL;
