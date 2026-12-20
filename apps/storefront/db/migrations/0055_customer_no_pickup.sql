-- 0055 — «Δεν παραλαμβάνει» mark on a customer (owner, 2026-12-20).
-- A customer who refused or never collected an order gets marked, so the next
-- order from them (same customer row, same email or same mobile) shows a red
-- warning in Admin → Παραγγελίες before anything is sent. The shop decides
-- what to do; checkout itself is not blocked.
-- Additive only: two nullable columns, nothing existing changes.
ALTER TABLE shop.customer
  ADD COLUMN IF NOT EXISTS no_pickup_at   timestamptz,
  ADD COLUMN IF NOT EXISTS no_pickup_note text;
