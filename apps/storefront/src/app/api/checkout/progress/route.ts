import { NextRequest } from "next/server";
import { checkRateLimit, rateLimitKey } from "@/lib/auth/session";
import { isCheckoutIssue } from "@/lib/checkout-issues";
import { markCheckoutStarted, recordCheckoutIssue } from "@/lib/checkout-progress";
import { CART_ID_COOKIE } from "@/lib/data/cart";
import { isCartId } from "@/lib/db/cart";

/**
 * POST /api/checkout/progress — what only the browser knows about a checkout:
 * that the page was opened, and what was missing when «Ολοκλήρωση» was
 * pressed. A beacon rather than a server action: Next runs actions one at a
 * time, and this must never hold up saving the address or placing the order.
 * Always 204.
 */
export async function POST(request: NextRequest) {
  const done = new Response(null, { status: 204 });
  if (process.env.VERCEL_ENV !== "production") return done;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return done;

  try {
    const cartId = request.cookies.get(CART_ID_COOKIE)?.value;
    if (!isCartId(cartId)) return done;
    const raw = await request.text();
    if (raw.length > 100) return done;
    const { event } = JSON.parse(raw) as { event?: unknown };
    if (event === "opened") {
      await markCheckoutStarted(cartId);
    } else if (isCheckoutIssue(event) && (await checkRateLimit(await rateLimitKey("checkout-progress"), 60, 3600))) {
      await recordCheckoutIssue(event);
    }
  } catch (e) {
    console.error("[checkout-progress]", e);
  }
  return done;
}
