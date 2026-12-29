import "server-only";
import { sql } from "@/lib/db/client";
import type { CheckoutIssue } from "@/lib/checkout-issues";
import { shopToday } from "@/lib/dates";

// Localhost and previews share the live database; their tests don't count.
const isLive = () => process.env.VERCEL_ENV === "production";

/** Counts one checkout problem. Never throws: statistics must not break a checkout. */
export async function recordCheckoutIssue(code: CheckoutIssue): Promise<void> {
  if (!isLive()) return;
  try {
    await sql`
      INSERT INTO shop.checkout_issue_daily AS t (day, code, count) VALUES (${shopToday()}::date, ${code}, 1)
      ON CONFLICT (day, code) DO UPDATE SET count = t.count + 1`;
  } catch (e) {
    console.error("[checkout] ISSUE_COUNT_FAILED", { code, error: String(e) });
  }
}

/** Marks the cart as having reached the checkout page; only the first visit counts. */
export async function markCheckoutStarted(cartId: string): Promise<void> {
  if (!isLive()) return;
  await sql`
    UPDATE shop.cart SET checkout_started_at = now()
     WHERE id = ${cartId} AND status = 'active' AND checkout_started_at IS NULL`;
}
