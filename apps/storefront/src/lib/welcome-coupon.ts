/**
 * The newsletter welcome coupon (owner, 2026-12-28). One source for the
 * numbers: what the signup forms and the email promise is built from the
 * same values the coupon is issued with.
 */
export const WELCOME_COUPON_VALUE_CENTS = 500;
export const WELCOME_COUPON_MIN_SUBTOTAL_CENTS = 6000;
export const WELCOME_COUPON_EXPIRY_DAYS = 30;

export const WELCOME_COUPON_VALUE_LABEL = `${WELCOME_COUPON_VALUE_CENTS / 100}€`;
export const WELCOME_COUPON_MIN_LABEL = `${WELCOME_COUPON_MIN_SUBTOTAL_CENTS / 100}€`;

export const WELCOME_COUPON_TERMS = `Ο προσωπικός σας κωδικός έρχεται με email. Ισχύει για μία αγορά από ${WELCOME_COUPON_MIN_LABEL}, για ${WELCOME_COUPON_EXPIRY_DAYS} ημέρες, ένας ανά email.`;

/** What a signup form says back, for both the homepage and the footer form. */
export const NEWSLETTER_MESSAGES = {
  coupon_sent: `Σας στείλαμε το κουπόνι των ${WELCOME_COUPON_VALUE_LABEL} στο email σας. Αν δεν το δείτε σε λίγα λεπτά, κοιτάξτε και στα ανεπιθύμητα.`,
  subscribed: "Καλώς ήρθατε στην οικογένεια MAVRAKIS HOME! Θα μαθαίνετε πρώτοι για νέα προϊόντα και προσφορές.",
  already_subscribed: "Αυτό το email είναι ήδη μέλος της οικογένειας MAVRAKIS HOME.",
  email_failed: "Η εγγραφή σας έγινε, αλλά το email με το κουπόνι δεν στάλθηκε. Παρακαλούμε δοκιμάστε ξανά σε λίγο.",
} as const;
