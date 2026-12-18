-- 0049 — where each order's visit came from (owner, 2026-12-18).
-- A coarse channel label set by checkout ("google", "facebook", "direct",
-- "ai:chatgpt", "utm:<campaign source>", "ref:<site>"), see
-- src/lib/traffic-source.ts. No visitor identifier. Nullable: older orders
-- and visitors whose browser blocks storage simply have none.
ALTER TABLE shop.orders ADD COLUMN IF NOT EXISTS source text;
COMMENT ON COLUMN shop.orders.source IS 'Channel of the visit that placed the order (lib/traffic-source.ts). Coarse label only, no visitor id.';
