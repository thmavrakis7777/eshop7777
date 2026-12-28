"use server";

import { checkRateLimit, rateLimitKey } from "@/lib/auth/session";
import { isValidEmail } from "@/lib/checkout-validation";
import { subscribeToNewsletter } from "@/lib/db/newsletter";
import { sendNewsletterConfirmationEmail, sendNewsletterSignupNotificationEmail } from "@/lib/email/send";
import type { NEWSLETTER_MESSAGES } from "@/lib/welcome-coupon";

export type NewsletterActionResult =
  | { ok: true; status: keyof typeof NEWSLETTER_MESSAGES }
  | { ok: false; error: string };

const GENERIC_ERROR = "Κάτι πήγε στραβά. Παρακαλούμε δοκιμάστε ξανά.";

export async function subscribeToNewsletterAction(input: {
  email: string;
  consent: boolean;
}): Promise<NewsletterActionResult> {
  const email = input.email.trim().toLowerCase();

  // The checkbox is the actual legal basis for this signup (explicit
  // opt-in, matching the site's cookie-consent pattern) — re-checked here
  // because the client-side disabled state is only a UX nicety, not a
  // security boundary.
  if (!input.consent) {
    return { ok: false, error: "Χρειαζόμαστε τη συναίνεσή σας για να σας εγγράψουμε στο newsletter." };
  }
  if (!isValidEmail(email)) {
    return { ok: false, error: "Μη έγκυρη διεύθυνση email." };
  }
  if (!(await checkRateLimit(await rateLimitKey("newsletter"), 5, 3600))) {
    return { ok: false, error: GENERIC_ERROR };
  }

  // Per address as well as per visitor: the form re-sends an unused coupon,
  // and must not become a way to flood someone else's inbox.
  if (!(await checkRateLimit(`newsletter-email:${email}`, 3, 86_400))) {
    return { ok: false, error: "Έχουμε ήδη στείλει email σε αυτή τη διεύθυνση. Κοιτάξτε και στα ανεπιθύμητα." };
  }

  try {
    const { status, unsubscribeToken, coupon } = await subscribeToNewsletter(email);
    // Someone already on the list with no coupon left to receive gets no
    // email — it would just be a noisy re-send.
    let sent = false;
    if (status === "subscribed" || coupon) {
      // Guarded separately: the row is already committed, so a failure here
      // must not read back as "signup failed".
      try {
        sent = await sendNewsletterConfirmationEmail(email, unsubscribeToken, coupon);
      } catch (err) {
        console.error("[newsletter] CONFIRMATION_EMAIL_FAILED", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (status === "subscribed") {
      // Best-effort, independent of the confirmation email above — the
      // owner not being notified must never affect what the customer sees.
      try {
        await sendNewsletterSignupNotificationEmail(email);
      } catch (err) {
        console.error("[newsletter] OWNER_NOTIFICATION_FAILED", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    // The code itself is never returned to the browser: receiving it by email
    // is what proves the address is real.
    if (coupon) return { ok: true, status: sent ? "coupon_sent" : "email_failed" };
    return { ok: true, status };
  } catch (err) {
    // Never log the email itself — this is unauthenticated customer PII and
    // the failure mode doesn't need it to be diagnosable.
    console.error("[newsletter] SUBSCRIBE_FAILED", { error: err instanceof Error ? err.message : String(err) });
    return { ok: false, error: GENERIC_ERROR };
  }
}
