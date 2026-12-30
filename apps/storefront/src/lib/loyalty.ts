/**
 * Loyalty reward constants — used by coupon issuance (lib/db/checkout.ts)
 * and the admin's default expiry (lib/admin/cms.ts). One source of number,
 * not a €50/5000 repeated independently in more than one place.
 *
 * The coupon is a surprise (owner, 2026-12-30): never mention it, or its
 * threshold, before a purchase. Someone planning one 120€ order would split
 * it in two just to earn it. It is shown only once an order has earned it.
 */
export const LOYALTY_REWARD_THRESHOLD_CENTS = 5000;
export const LOYALTY_REWARD_VALUE_CENTS = 500;
export const LOYALTY_REWARD_DEFAULT_EXPIRY_DAYS = 60;
// The smallest purchase a new coupon can be used on (owner, 2026-12-30).
// Coupons issued before that date have no minimum and keep their terms.
export const LOYALTY_REWARD_MIN_SUBTOTAL_CENTS = 6000;

/** «για μία αγορά από 60€», or null for an older coupon with no minimum. */
export function loyaltyMinimumLabel(minSubtotalCents: number): string | null {
  if (minSubtotalCents <= 0) return null;
  return `για μία αγορά από ${(minSubtotalCents / 100).toLocaleString("el-GR")}€`;
}
