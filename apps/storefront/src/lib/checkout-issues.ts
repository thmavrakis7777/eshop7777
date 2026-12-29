/**
 * Every reason the checkout can stop someone, with the owner's wording.
 * Counted per day in shop.checkout_issue_daily (0059); a code outside this
 * list is never stored.
 */
export const CHECKOUT_ISSUES = {
  // Pressed «Ολοκλήρωση» with something missing or wrong (sent by CheckoutForm).
  "field:email": "Έλειπε ή ήταν λάθος το email",
  "field:name": "Έλειπε το ονοματεπώνυμο",
  "field:phone": "Έλειπε ή ήταν λάθος το τηλέφωνο",
  "field:address": "Έλειπε ή ήταν λάθος η διεύθυνση",
  "field:postal": "Έλειπε ή ήταν λάθος ο ΤΚ",
  "field:billing": "Έλειπε η διεύθυνση χρέωσης",
  "field:invoice": "Έλειπαν στοιχεία τιμολογίου",
  "field:shipping": "Δεν είχαν διαλέξει τρόπο αποστολής",
  "field:stock": "Ζήτησαν περισσότερα από όσα υπάρχουν",
  // Refused by the shop (recorded in lib/actions/checkout.ts).
  no_shipping: "Κανένας τρόπος αποστολής για τη διεύθυνση",
  insufficient_inventory: "Το προϊόν εξαντλήθηκε πριν ολοκληρώσουν",
  discount_unavailable: "Ο κωδικός έκπτωσης δεν ίσχυε πια",
  on_order_payment: "Κατόπιν παραγγελίας με άλλη πληρωμή από αντικαταβολή",
  missing_details: "Έλειπαν στοιχεία στην ολοκλήρωση",
  not_found: "Το καλάθι είχε λήξει",
  error: "Τεχνικό σφάλμα",
} as const;

export type CheckoutIssue = keyof typeof CHECKOUT_ISSUES;

export const isCheckoutIssue = (code: unknown): code is CheckoutIssue =>
  typeof code === "string" && Object.hasOwn(CHECKOUT_ISSUES, code);

/** The group an invalid field belongs to, from its id in the form (findFirstInvalidFieldId). */
export function issueForField(fieldId: string): CheckoutIssue {
  if (fieldId.startsWith("billing-")) return "field:billing";
  if (fieldId.startsWith("invoice-")) return "field:invoice";
  switch (fieldId) {
    case "checkout-email": return "field:email";
    case "checkout-first-name":
    case "checkout-last-name": return "field:name";
    case "checkout-phone": return "field:phone";
    case "checkout-postal-code": return "field:postal";
    default: return "field:address";
  }
}
