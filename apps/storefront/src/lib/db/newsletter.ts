import "server-only";
import { sql, transaction, type Tx } from "@/lib/db/client";
import { newDiscountCode } from "@/lib/db/discount-code";
import { endOfShopDay, shopDateString } from "@/lib/dates";
import {
  WELCOME_COUPON_EXPIRY_DAYS,
  WELCOME_COUPON_MIN_SUBTOTAL_CENTS,
  WELCOME_COUPON_VALUE_CENTS,
} from "@/lib/welcome-coupon";

export type WelcomeCoupon = { code: string; endsAt: Date };

export type NewsletterSubscribeResult = {
  status: "subscribed" | "already_subscribed";
  // For the one-click unsubscribe link in the email.
  unsubscribeToken: string;
  // The welcome coupon to email: just issued, or issued earlier and still
  // unused — so asking again re-sends the same code instead of leaving
  // someone whose email never arrived without it. Null once it is used,
  // expired or removed.
  coupon: WelcomeCoupon | null;
};

type SubscriberRow = {
  id: string;
  is_active: boolean;
  unsubscribe_token: string;
  welcome_discount_id: string | null;
  welcome_coupon_issued_at: Date | null;
};

/** The subscriber's one welcome coupon. The caller holds the row's lock. */
async function welcomeCouponFor(tx: Tx, row: SubscriberRow): Promise<WelcomeCoupon | null> {
  if (row.welcome_coupon_issued_at) {
    if (!row.welcome_discount_id) return null;
    const [open] = await tx<{ code: string; ends_at: Date }[]>`
      SELECT code, ends_at FROM shop.discount
       WHERE id = ${row.welcome_discount_id} AND is_active AND ends_at > now()
         AND (max_redemptions IS NULL OR redemption_count < max_redemptions)`;
    return open ? { code: open.code, endsAt: new Date(open.ends_at) } : null;
  }

  const code = await newDiscountCode(tx, "WELCOME");
  if (!code) return null;
  // To the end of the day in Greece: the email promises a date, not an hour.
  const endsAt = endOfShopDay(shopDateString(new Date(Date.now() + WELCOME_COUPON_EXPIRY_DAYS * 86_400_000)));
  const [discount] = await tx<{ id: string }[]>`
    INSERT INTO shop.discount (code, description, type, value, min_subtotal_cents, ends_at, max_redemptions, is_active)
    VALUES (${code}, 'Κουπόνι εγγραφής newsletter', 'fixed', ${WELCOME_COUPON_VALUE_CENTS},
            ${WELCOME_COUPON_MIN_SUBTOTAL_CENTS}, ${endsAt}, 1, true)
    RETURNING id`;
  await tx`
    UPDATE shop.newsletter_subscriber
       SET welcome_discount_id = ${discount.id}, welcome_coupon_issued_at = now()
     WHERE id = ${row.id}`;
  return { code, endsAt };
}

/**
 * Subscribes an email and hands back its welcome coupon, in one transaction.
 * The insert-or-nothing followed by FOR UPDATE means two submissions of the
 * same email queue up on one row, so they can never issue two coupons.
 *
 * Someone who joined before the coupon existed gets theirs the first time
 * they fill in the form again.
 */
export async function subscribeToNewsletter(email: string): Promise<NewsletterSubscribeResult> {
  return transaction(async (tx) => {
    const inserted = await tx<{ id: string }[]>`
      INSERT INTO shop.newsletter_subscriber (email) VALUES (${email})
      ON CONFLICT (lower(email)) DO NOTHING
      RETURNING id`;
    const [row] = await tx<SubscriberRow[]>`
      SELECT id, is_active, unsubscribe_token, welcome_discount_id, welcome_coupon_issued_at
        FROM shop.newsletter_subscriber WHERE lower(email) = lower(${email}) FOR UPDATE`;

    if (!row.is_active) {
      // Previously unsubscribed — signing up again is a fresh subscription.
      // The token from the prior subscription is reused rather than
      // rotated: it was never handed to anyone but this same email address,
      // and keeping it stable means an old confirmation email's unsubscribe
      // link (if the customer kept it) still works.
      await tx`
        UPDATE shop.newsletter_subscriber
           SET is_active = true, unsubscribed_at = NULL, subscribed_at = now()
         WHERE id = ${row.id}`;
    }

    return {
      status: inserted.length > 0 || !row.is_active ? ("subscribed" as const) : ("already_subscribed" as const),
      unsubscribeToken: row.unsubscribe_token,
      coupon: await welcomeCouponFor(tx, row),
    };
  });
}

export type UnsubscribeResult = "unsubscribed" | "already_unsubscribed" | "invalid";

/**
 * One-click, no-login unsubscribe — the token is the entire auth model
 * (192 bits, unique, never exposed anywhere but this one recipient's own
 * email). Idempotent by construction: unsubscribing an already-inactive row
 * is a no-op that still reports success, so clicking the link twice (or an
 * email client re-fetching it) never errors.
 */
export async function unsubscribeByToken(token: string): Promise<UnsubscribeResult> {
  if (!token) return "invalid";

  const existing = await sql<{ is_active: boolean }[]>`
    SELECT is_active FROM shop.newsletter_subscriber WHERE unsubscribe_token = ${token}`;
  if (existing.length === 0) return "invalid";
  if (!existing[0].is_active) return "already_unsubscribed";

  await sql`
    UPDATE shop.newsletter_subscriber
       SET is_active = false, unsubscribed_at = now()
     WHERE unsubscribe_token = ${token}`;
  return "unsubscribed";
}
