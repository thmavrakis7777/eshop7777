-- Every order now leaves a customer record behind (owner, 2026-12-18): name,
-- mobile and email of whoever ordered, guest or account, kept even when the
-- order itself is later deleted. Before this, a guest's phone lived only on
-- the order, so deleting #1035/#1036 lost the customer entirely.
--
-- Admin-only columns, deliberately NOT the customer's own `phone` or a
-- customer_address row: registering with an email upgrades its existing
-- guest row in place (registerCustomer), so anything stored in the
-- customer-facing fields would be shown to whoever registers that email
-- first. These are read by lib/admin/customers.ts and nothing else.
ALTER TABLE shop.customer
  ADD COLUMN IF NOT EXISTS order_phone text,
  ADD COLUMN IF NOT EXISTS order_address jsonb,
  ADD COLUMN IF NOT EXISTS last_order_at timestamptz;

COMMENT ON COLUMN shop.customer.order_phone IS
  'Mobile from the latest order (admin-only; never shown to the customer).';
COMMENT ON COLUMN shop.customer.order_address IS
  'Shipping address from the latest order (admin-only).';
