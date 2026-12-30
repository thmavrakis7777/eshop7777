import "server-only";
import { escapeHtml } from "@/lib/email/send-core";
import { siteUrl } from "@/lib/site-config";
import type { OrderEmailData } from "@/lib/db/order-email";
import { ON_ORDER_DELIVERY_TEXT } from "@/lib/stock";
import { loyaltyMinimumLabel } from "@/lib/loyalty";
import { formatMetres, perMetreCents } from "@/lib/length";

/**
 * HTML builders for the two transactional emails. Split out of send.ts
 * (which owns the Resend transport) purely so that file doesn't turn into an
 * 800-line mix of "how to call an API" and "how to lay out a table" — this
 * is still the one email service, not a second one.
 *
 * Table-based layout throughout, inline styles only, no media queries: the
 * target is Gmail/Outlook/Apple Mail rendering, which strip <style> blocks
 * and modern CSS unpredictably. A max-width:560px single column already
 * reads fine on a narrow phone screen without a responsive breakpoint.
 */

const INK = "#1c1b19";
const MUTED = "#6b6862";
const BORDER = "#e7e5e1";
const SURFACE = "#f6f5f3";
// The storefront's --color-accent, used for the «Κατόπιν παραγγελίας» note.
const ACCENT = "#b5502e";

// Fixed by design (task spec) — the one intentionally hardcoded URL in these
// templates; everything else in this file is order data.
const GOOGLE_REVIEW_URL = "https://g.page/r/CTF_LbREk3QQEBE/review";

const money = (cents: number) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;

function ctaButton(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0">
    <tr><td style="border-radius:8px;background:${INK}">
      <a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:600;color:#fff;text-decoration:none">${escapeHtml(label)}</a>
    </td></tr>
  </table>`;
}

function productRow(item: OrderEmailData["items"][number]): string {
  const image = item.imageUrl
    ? `<img src="${escapeHtml(item.imageUrl)}" width="56" height="56" alt="${escapeHtml(item.title)}" style="display:block;width:56px;height:56px;border-radius:6px;object-fit:cover;background:${SURFACE}">`
    : `<div style="width:56px;height:56px;border-radius:6px;background:${SURFACE}"></div>`;

  return `<tr>
    <td style="padding:12px 0;border-bottom:1px solid ${BORDER}" width="56">${image}</td>
    <td style="padding:12px 0 12px 12px;border-bottom:1px solid ${BORDER};font-size:14px;color:${INK}">
      ${escapeHtml(item.title)}${item.variantTitle ? `<br><span style="font-size:12px;color:${MUTED}">${escapeHtml(item.variantTitle)}</span>` : ""}
      ${item.sku ? `<br><span style="font-size:11px;color:${MUTED}">SKU: ${escapeHtml(item.sku)}</span>` : ""}
      <br><span style="font-size:12px;color:${MUTED}">${
        // Sold by length: «Μήκος: 2,5 μ × 3,00 €/μ», not «Ποσότητα: 5 × 1,50 €».
        item.lengthStepCm != null
          ? `Μήκος: ${formatMetres(item.quantity, item.lengthStepCm)} × ${money(perMetreCents(item.unitPriceCents, item.lengthStepCm))}/μ`
          : `Ποσότητα: ${item.quantity} × ${money(item.unitPriceCents)}`
      }</span>
      ${item.onOrderQuantity > 0 ? `<br><span style="font-size:12px;color:${ACCENT}">${escapeHtml(ON_ORDER_DELIVERY_TEXT)}</span>` : ""}
    </td>
    <td style="padding:12px 0;border-bottom:1px solid ${BORDER};font-size:14px;font-weight:600;color:${INK};text-align:right;white-space:nowrap" valign="top">
      ${money(item.lineTotalCents)}
    </td>
  </tr>`;
}

function summaryBlock(order: OrderEmailData): string {
  const netCents = order.totalCents - order.vatCents;
  const rows: string[] = [
    row("Υποσύνολο", money(order.subtotalCents)),
  ];
  if (order.discountCents > 0) {
    rows.push(row(order.discountCode ? `Έκπτωση (${order.discountCode})` : "Έκπτωση", `−${money(order.discountCents)}`));
  }
  // shipping_cents already reflects any heavy/oversized-item surcharge worked
  // out at checkout (lib/db/cart.ts computeTotals) — it is stored as one
  // number, not a base-cost-plus-surcharge pair, so one line is the honest
  // representation, not a fabricated split.
  rows.push(row(`Μεταφορικά${order.shippingMethodName ? ` (${escapeHtml(order.shippingMethodName)})` : ""}`, money(order.shippingCents)));

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;font-size:13px">
    ${rows.join("")}
    <tr><td colspan="2" style="padding-top:10px;border-top:1px solid ${BORDER}"></td></tr>
    <tr>
      <td style="padding:6px 0 0;font-size:16px;font-weight:700;color:${INK}">Σύνολο</td>
      <td style="padding:6px 0 0;font-size:16px;font-weight:700;color:${INK};text-align:right;white-space:nowrap">${money(order.totalCents)}</td>
    </tr>
    <tr>
      <td colspan="2" style="padding-top:4px;font-size:11px;color:${MUTED}">
        Καθαρή αξία ${money(netCents)} · ΦΠΑ ${order.vatRate}% ${money(order.vatCents)}
      </td>
    </tr>
  </table>`;

  function row(label: string, value: string): string {
    return `<tr>
      <td style="padding:3px 0;color:${MUTED}">${label}</td>
      <td style="padding:3px 0 3px 12px;text-align:right;color:${INK};white-space:nowrap" valign="top">${value}</td>
    </tr>`;
  }
}

/** « (ισχύει για μία αγορά από 60€, έως 28 Φεβ 2027)» — only the terms it has. */
function loyaltyTerms(reward: NonNullable<OrderEmailData["loyaltyReward"]>): string {
  const terms = [
    loyaltyMinimumLabel(reward.minSubtotalCents),
    reward.endsAtFormatted ? `έως ${reward.endsAtFormatted}` : null,
  ].filter((t) => t !== null);
  return terms.length > 0 ? ` (ισχύει ${terms.join(", ")})` : "";
}

function loyaltyRewardBlock(reward: NonNullable<OrderEmailData["loyaltyReward"]>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};border-radius:10px;margin-top:20px">
    <tr><td style="padding:18px 20px">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:8px">Ανταμοιβή πιστότητας</div>
      <p style="margin:0;font-size:13px;color:${INK}">
        Κερδίσατε ένα κουπόνι έκπτωσης 5€ για την επόμενη παραγγελία σας:
        <strong style="font-family:monospace">${escapeHtml(reward.code)}</strong>
        ${escapeHtml(loyaltyTerms(reward))}
      </p>
    </td></tr>
  </table>`;
}

const PAYMENT_METHOD_LABELS: Record<string, string> = { cod: "Αντικαταβολή", bank_transfer: "Τραπεζική κατάθεση" };
function paymentMethodLabel(method: string): string {
  return PAYMENT_METHOD_LABELS[method] ?? method;
}

// Store pickup: the customer comes to the shop, so the email names the shop
// (and its address from Ρυθμίσεις) rather than echoing the customer's own
// address back as if the order were being sent there.
function pickupBlock(storeName: string, contact: { phone: string | null; address: string | null }): string {
  return `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Παραλαβή από</div>
    <p style="margin:0;font-size:13px;line-height:1.6;color:${INK}">
      ${escapeHtml(storeName)}${contact.address ? `<br>${escapeHtml(contact.address)}` : ""}${contact.phone ? `<br><span style="color:${MUTED}">${escapeHtml(contact.phone)}</span>` : ""}
    </p>`;
}

function thankYouLine(storeName: string, isPickup: boolean): string {
  return `Σας ευχαριστούμε θερμά που επιλέξατε το ${storeName}. Ετοιμάζουμε την παραγγελία σας και θα σας ενημερώσουμε ${
    isPickup ? "μόλις είναι έτοιμη για παραλαβή" : "μόλις αποσταλεί"
  }.`;
}

function addressBlock(address: OrderEmailData["shippingAddress"]): string {
  if (!address) return "";
  const name = [address.firstName, address.lastName].filter(Boolean).join(" ");
  return `<p style="margin:0;font-size:13px;line-height:1.6;color:${INK}">
    ${name ? `${escapeHtml(name)}<br>` : ""}
    ${escapeHtml(address.addressLine1)}${address.addressLine2 ? `, ${escapeHtml(address.addressLine2)}` : ""}<br>
    ${escapeHtml(address.postalCode)} ${escapeHtml(address.city)}
    ${address.phone ? `<br><span style="color:${MUTED}">${escapeHtml(address.phone)}</span>` : ""}
  </p>`;
}

// The Τιμολόγιο details exactly as they'll be printed on the invoice — in
// the customer's copy so a wrong ΑΦΜ or name is caught before the invoice
// is issued, and in the owner's alert so an invoice order isn't mistaken
// for the usual Απόδειξη. Only ever rendered for invoice orders.
function invoiceBlock(invoice: NonNullable<OrderEmailData["invoice"]>): string {
  return `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Τιμολόγιο</div>
    <p style="margin:0;font-size:13px;line-height:1.6;color:${INK}">
      ${escapeHtml(invoice.companyName)}<br>
      <span style="color:${MUTED}">ΑΦΜ: ${escapeHtml(invoice.afm)} · ΔΟΥ: ${escapeHtml(invoice.doy)}</span>
      ${invoice.activity ? `<br><span style="color:${MUTED}">${escapeHtml(invoice.activity)}</span>` : ""}
    </p>`;
}

function invoiceTextLines(invoice: OrderEmailData["invoice"]): (string | null)[] {
  if (!invoice) return [];
  return [
    `Τιμολόγιο: ${invoice.companyName}`,
    `ΑΦΜ: ${invoice.afm} · ΔΟΥ: ${invoice.doy}`,
    invoice.activity ? `Δραστηριότητα: ${invoice.activity}` : null,
    ``,
  ];
}

function footer(storeName: string, contact: { phone: string | null; email: string | null; address: string | null }): string {
  const legalLinks = [
    ["Όροι Χρήσης", "/oroi-xrisis"],
    ["Πολιτική Απορρήτου", "/aporrito"],
    ["Πολιτική Cookies", "/cookies"],
  ]
    .map(([label, href]) => `<a href="${siteUrl}${href}" style="color:${MUTED};text-decoration:underline">${label}</a>`)
    .join(" · ");

  return `<tr><td style="padding:28px 32px 0">
    <div style="border-top:1px solid ${BORDER};padding-top:20px;font-size:12px;line-height:1.8;color:${MUTED}">
      <strong style="color:${INK}">${escapeHtml(storeName)}</strong><br>
      ${contact.address ? `${escapeHtml(contact.address)}<br>` : ""}
      ${[contact.phone, contact.email].filter((v): v is string => Boolean(v)).map(escapeHtml).join(" · ")}
      <div style="margin-top:10px">${legalLinks}</div>
    </div>
  </td></tr>`;
}

export function shell(opts: { previewText: string; bodyHtml: string; storeName: string; contact: { phone: string | null; email: string | null; address: string | null } }): string {
  return `<!doctype html>
<html lang="el">
<body style="margin:0;padding:0;background:${SURFACE};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden">${escapeHtml(opts.previewText)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
        <tr><td valign="middle" style="padding:20px 32px;text-align:center">
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;letter-spacing:0.04em;color:${INK}">${escapeHtml(opts.storeName.toUpperCase())}</div>
        </td></tr>
        <tr><td style="padding:8px 32px 32px">${opts.bodyHtml}</td></tr>
        ${footer(opts.storeName, opts.contact)}
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function orderConfirmationHtml(
  order: OrderEmailData,
  ctx: { storeName: string; contact: { phone: string | null; email: string | null; address: string | null }; orderUrl: string }
): string {
  const itemRows = order.items.map(productRow).join("");
  const body = `
    <h1 style="margin:0 0 4px;font-size:22px;font-weight:700;color:${INK}">Ευχαριστούμε για την παραγγελία σας!</h1>
    <p style="margin:0 0 20px;font-size:14px;color:${MUTED}">Παραγγελία <strong style="color:${INK}">#${order.orderNumber}</strong> · ${escapeHtml(order.createdAtFormatted)}</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows}</table>
    ${summaryBlock(order)}
    ${order.loyaltyReward ? loyaltyRewardBlock(order.loyaltyReward) : ""}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px">
      <tr><td>
        <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Τρόπος πληρωμής</div>
        <p style="margin:0;font-size:13px;color:${INK}">${escapeHtml(paymentMethodLabel(order.paymentMethod))}</p>
      </td></tr>
      <tr><td style="padding-top:16px">
        ${order.isPickup
          ? pickupBlock(ctx.storeName, ctx.contact)
          : `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Παράδοση σε</div>
        ${addressBlock(order.shippingAddress)}`}
      </td></tr>
      ${order.invoice ? `<tr><td style="padding-top:16px">${invoiceBlock(order.invoice)}</td></tr>` : ""}
      ${order.customerNote ? `<tr><td style="padding-top:16px">${customerNoteBlock(order.customerNote)}</td></tr>` : ""}
    </table>

    ${ctaButton("Δείτε την παραγγελία σας", ctx.orderUrl)}

    <p style="margin:16px 0 0;font-size:13px;line-height:1.7;color:${MUTED}">
      ${escapeHtml(thankYouLine(ctx.storeName, order.isPickup))}
    </p>`;

  return shell({
    previewText: `Η παραγγελία σας #${order.orderNumber} καταχωρήθηκε επιτυχώς.`,
    bodyHtml: body,
    storeName: ctx.storeName,
    contact: ctx.contact,
  });
}

export function orderConfirmationText(order: OrderEmailData, ctx: { storeName: string; orderUrl: string }): string {
  const lines = order.items.map((i) => `${i.title} × ${i.quantity} — ${money(i.lineTotalCents)}`);
  const netCents = order.totalCents - order.vatCents;
  return [
    `Ευχαριστούμε για την παραγγελία σας!`,
    ``,
    `Παραγγελία #${order.orderNumber} · ${order.createdAtFormatted}`,
    ``,
    ...lines,
    ``,
    `Υποσύνολο: ${money(order.subtotalCents)}`,
    order.discountCents > 0 ? `Έκπτωση: −${money(order.discountCents)}` : null,
    `Μεταφορικά: ${money(order.shippingCents)}`,
    `Σύνολο: ${money(order.totalCents)} (Καθαρή αξία ${money(netCents)}, ΦΠΑ ${order.vatRate}% ${money(order.vatCents)})`,
    ``,
    `Τρόπος πληρωμής: ${paymentMethodLabel(order.paymentMethod)}`,
    ``,
    ...invoiceTextLines(order.invoice),
    ...customerNoteTextLines(order.customerNote),
    order.loyaltyReward
      ? `Κερδίσατε ένα κουπόνι έκπτωσης 5€ για την επόμενη παραγγελία σας: ${order.loyaltyReward.code}${loyaltyTerms(order.loyaltyReward)}`
      : null,
    order.loyaltyReward ? `` : null,
    `Δείτε την παραγγελία σας: ${ctx.orderUrl}`,
    ``,
    thankYouLine(ctx.storeName, order.isPickup),
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export function shipmentNotificationHtml(
  order: OrderEmailData,
  ctx: { storeName: string; contact: { phone: string | null; email: string | null; address: string | null }; orderUrl: string }
): string {
  const trackingSection = order.trackingUrl
    ? ctaButton("Παρακολούθηση αποστολής", order.trackingUrl)
    : `<p style="margin:16px 0 0;font-size:13px;color:${MUTED}">Κωδικός αποστολής: <strong style="color:${INK};font-family:monospace">${escapeHtml(order.trackingCode ?? "")}</strong></p>`;

  const body = `
    <h1 style="margin:0 0 4px;font-size:22px;font-weight:700;color:${INK}">Η παραγγελία σας απεστάλη!</h1>
    <p style="margin:0 0 20px;font-size:14px;color:${MUTED}">Παραγγελία <strong style="color:${INK}">#${order.orderNumber}</strong></p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};border-radius:10px">
      <tr><td style="padding:18px 20px">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:8px">Στοιχεία αποστολής</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px">
          <tr><td style="padding:3px 0;color:${INK}"><span style="color:${MUTED}">Εταιρεία μεταφοράς:</span> <span style="font-weight:600">${escapeHtml(order.courierName ?? "")}</span></td></tr>
          <tr><td style="padding:3px 0;color:${INK}"><span style="color:${MUTED}">Κωδικός αποστολής:</span> <span style="font-family:monospace">${escapeHtml(order.trackingCode ?? "")}</span></td></tr>
        </table>
      </td></tr>
    </table>

    ${trackingSection}

    <p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:${MUTED}">
      Η παραγγελία σας βρίσκεται καθ' οδόν προς εσάς. Αν χρειαστείτε βοήθεια με την παραλαβή, επικοινωνήστε μαζί μας.
    </p>`;

  return shell({
    previewText: `Η παραγγελία σας #${order.orderNumber} απεστάλη.`,
    bodyHtml: body,
    storeName: ctx.storeName,
    contact: ctx.contact,
  });
}

/**
 * Owner-facing "you have a new order" — same visual system as the customer
 * confirmation (same productRow/summaryBlock/addressBlock), plus a customer
 * identity block the customer's own copy has no reason to show itself.
 * Links to the admin order page, not the public confirmation page.
 */
export function ownerOrderNotificationHtml(
  order: OrderEmailData,
  ctx: { storeName: string; contact: { phone: string | null; email: string | null; address: string | null }; adminOrderUrl: string }
): string {
  const itemRows = order.items.map(productRow).join("");
  const customerName = [order.shippingAddress?.firstName, order.shippingAddress?.lastName].filter(Boolean).join(" ");
  const customerPhone = order.shippingAddress?.phone;

  const body = `
    <h1 style="margin:0 0 4px;font-size:22px;font-weight:700;color:${INK}">Νέα παραγγελία!</h1>
    <p style="margin:0 0 20px;font-size:14px;color:${MUTED}">Παραγγελία <strong style="color:${INK}">#${order.orderNumber}</strong> · ${escapeHtml(order.createdAtFormatted)}</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};border-radius:10px;margin-bottom:20px">
      <tr><td style="padding:16px 20px">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:8px">Πελάτης</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px">
          ${customerName ? `<tr><td style="padding:2px 0;color:${MUTED}">Όνομα</td><td style="padding:2px 0;text-align:right;color:${INK}">${escapeHtml(customerName)}</td></tr>` : ""}
          <tr><td style="padding:2px 0;color:${MUTED}">Email</td><td style="padding:2px 0;text-align:right;color:${INK}">${escapeHtml(order.email)}</td></tr>
          ${customerPhone ? `<tr><td style="padding:2px 0;color:${MUTED}">Τηλέφωνο</td><td style="padding:2px 0;text-align:right;color:${INK}">${escapeHtml(customerPhone)}</td></tr>` : ""}
        </table>
      </td></tr>
    </table>
    ${
      order.invoice
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};border-radius:10px;margin-bottom:20px">
      <tr><td style="padding:16px 20px">${invoiceBlock(order.invoice)}</td></tr>
    </table>`
        : ""
    }

    ${
      // First thing after the customer block: «κουδούνι Παπαδάκης, 2ος» is
      // what the person packing and delivering must not miss.
      order.customerNote
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};border-radius:10px;margin-bottom:20px">
      <tr><td style="padding:16px 20px">${customerNoteBlock(order.customerNote)}</td></tr>
    </table>`
        : ""
    }

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows}</table>
    ${summaryBlock(order)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px">
      <tr>
        <td width="50%" valign="top" style="padding-right:10px">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Τρόπος πληρωμής</div>
          <p style="margin:0;font-size:13px;color:${INK}">${escapeHtml(paymentMethodLabel(order.paymentMethod))}</p>
        </td>
        <td width="50%" valign="top" style="padding-left:10px">
          ${
            // Pickup is said outright, so the customer's address below isn't
            // read as "send it here"; it stays for reference.
            order.isPickup
              ? `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Τρόπος παράδοσης</div>
          <p style="margin:0 0 10px;font-size:13px;font-weight:700;color:${ACCENT}">Παραλαβή από το κατάστημα</p>
          <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Στοιχεία πελάτη</div>`
              : `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Παράδοση σε${
                  order.shippingMethodName ? ` · ${escapeHtml(order.shippingMethodName)}` : ""
                }</div>`
          }
          ${addressBlock(order.shippingAddress)}
        </td>
      </tr>
    </table>

    ${ctaButton("Άνοιγμα παραγγελίας", ctx.adminOrderUrl)}`;

  return shell({
    previewText: `Νέα παραγγελία #${order.orderNumber} — ${money(order.totalCents)}`,
    bodyHtml: body,
    storeName: ctx.storeName,
    contact: ctx.contact,
  });
}

export function ownerOrderNotificationText(order: OrderEmailData, ctx: { adminOrderUrl: string }): string {
  const lines = order.items.map((i) => `${i.title} × ${i.quantity} — ${money(i.lineTotalCents)}`);
  const customerName = [order.shippingAddress?.firstName, order.shippingAddress?.lastName].filter(Boolean).join(" ");
  return [
    `Νέα παραγγελία #${order.orderNumber}`,
    ``,
    customerName ? `Πελάτης: ${customerName}` : null,
    `Email: ${order.email}`,
    order.shippingAddress?.phone ? `Τηλέφωνο: ${order.shippingAddress.phone}` : null,
    ``,
    ...invoiceTextLines(order.invoice),
    ...customerNoteTextLines(order.customerNote),
    ...lines,
    ``,
    `Σύνολο: ${money(order.totalCents)}`,
    order.isPickup ? `Τρόπος παράδοσης: Παραλαβή από το κατάστημα` : order.shippingMethodName ? `Τρόπος παράδοσης: ${order.shippingMethodName}` : null,
    `Τρόπος πληρωμής: ${paymentMethodLabel(order.paymentMethod)}`,
    ``,
    `Άνοιγμα παραγγελίας: ${ctx.adminOrderUrl}`,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export function shipmentNotificationText(order: OrderEmailData, ctx: { storeName: string; orderUrl: string }): string {
  return [
    `Η παραγγελία σας απεστάλη!`,
    ``,
    `Παραγγελία #${order.orderNumber}`,
    ``,
    `Εταιρεία μεταφοράς: ${order.courierName ?? ""}`,
    `Κωδικός αποστολής: ${order.trackingCode ?? ""}`,
    order.trackingUrl ? `Παρακολούθηση: ${order.trackingUrl}` : null,
    ``,
    `Δείτε την παραγγελία σας: ${ctx.orderUrl}`,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

/**
 * The Google-review ask. It rode on the shipment and «έτοιμη / βγήκε για
 * παράδοση» emails until 2026-11-10, which asked the customer to rate an
 * order they had not received yet; now it is only in the thank-you email
 * sent when the order is marked «Παραδόθηκε» (deliveredThankYouHtml).
 */
function reviewBlock(storeName: string): string {
  return `<div style="margin-top:24px;border-top:1px solid ${BORDER};padding-top:20px">
      <p style="margin:0 0 6px;font-size:15px;font-weight:700;color:${INK}">Η γνώμη σας είναι σημαντική για εμάς</p>
      <p style="margin:0;font-size:13px;line-height:1.7;color:${MUTED}">
        Ευχαριστούμε που επιλέξατε το ${escapeHtml(storeName)}. Αν μείνατε ικανοποιημένοι από την εμπειρία σας, θα χαρούμε πολύ
        να μοιραστείτε την αξιολόγησή σας στο Google — η γνώμη σας βοηθά και άλλους πελάτες να μας γνωρίσουν.
      </p>
      ${ctaButton("Αφήστε μας μια αξιολόγηση στο Google", GOOGLE_REVIEW_URL)}
    </div>`;
}

type Contact = { phone: string | null; email: string | null; address: string | null };

/** The customer's «Σχόλια παραγγελίας», line breaks kept. */
function customerNoteBlock(note: string): string {
  return `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin-bottom:6px">Σχόλια παραγγελίας</div>
        <p style="margin:0;font-size:13px;line-height:1.6;color:${INK}">${escapeHtml(note).replace(/\n/g, "<br>")}</p>`;
}

function customerNoteTextLines(note: string | null): string[] {
  return note ? [`Σχόλια παραγγελίας: ${note}`, ``] : [];
}

/**
 * «Έτοιμη για παραλαβή» (store pickup) or «Βγήκε για παράδοση» (the shop's
 * own Heraklion delivery) — the no-courier counterpart of the shipment
 * email, sent from the admin order page with one button (owner's request,
 * 2026-11-09).
 */
export function readyNotificationHtml(
  order: OrderEmailData,
  ctx: { storeName: string; contact: Contact; orderUrl: string; kind: "pickup" | "local" }
): string {
  const cod = order.paymentMethod === "cod";
  const where =
    ctx.kind === "pickup"
      ? `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin:20px 0 6px">Παραλαβή από</div>
    <p style="margin:0;font-size:13px;line-height:1.6;color:${INK}">
      ${escapeHtml(ctx.storeName)}${ctx.contact.address ? `<br>${escapeHtml(ctx.contact.address)}` : ""}${ctx.contact.phone ? `<br><span style="color:${MUTED}">${escapeHtml(ctx.contact.phone)}</span>` : ""}
    </p>`
      : `<div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:${MUTED};text-transform:uppercase;margin:20px 0 6px">Παράδοση σε</div>
    ${addressBlock(order.shippingAddress)}`;
  const note =
    ctx.kind === "pickup"
      ? `Σας περιμένουμε στο κατάστημα.${cod ? " Θα εξοφλήσετε κατά την παραλαβή." : ""}`
      : `Η παραγγελία σας βρίσκεται καθ' οδόν και θα σας την παραδώσουμε σύντομα.${cod ? " Θα εξοφλήσετε κατά την παράδοση." : ""}`;

  const body = `
    <h1 style="margin:0 0 4px;font-size:22px;font-weight:700;color:${INK}">${ctx.kind === "pickup" ? "Η παραγγελία σας είναι έτοιμη!" : "Η παραγγελία σας είναι καθ' οδόν!"}</h1>
    <p style="margin:0;font-size:14px;color:${MUTED}">Παραγγελία <strong style="color:${INK}">#${order.orderNumber}</strong></p>
    ${where}
    <p style="margin:16px 0 0;font-size:13px;line-height:1.7;color:${MUTED}">${escapeHtml(note)} Για οποιαδήποτε απορία, επικοινωνήστε μαζί μας.</p>
    ${ctaButton("Δείτε την παραγγελία σας", ctx.orderUrl)}`;

  return shell({
    previewText:
      ctx.kind === "pickup"
        ? `Η παραγγελία σας #${order.orderNumber} είναι έτοιμη για παραλαβή.`
        : `Η παραγγελία σας #${order.orderNumber} βγήκε για παράδοση.`,
    bodyHtml: body,
    storeName: ctx.storeName,
    contact: ctx.contact,
  });
}

export function readyNotificationText(
  order: OrderEmailData,
  ctx: { storeName: string; contact: Contact; orderUrl: string; kind: "pickup" | "local" }
): string {
  const cod = order.paymentMethod === "cod";
  return [
    ctx.kind === "pickup" ? `Η παραγγελία σας είναι έτοιμη!` : `Η παραγγελία σας είναι καθ' οδόν!`,
    ``,
    `Παραγγελία #${order.orderNumber}`,
    ``,
    ctx.kind === "pickup"
      ? `Παραλαβή από: ${ctx.storeName}${ctx.contact.address ? `, ${ctx.contact.address}` : ""}`
      : `Θα σας την παραδώσουμε σύντομα.`,
    cod ? (ctx.kind === "pickup" ? `Θα εξοφλήσετε κατά την παραλαβή.` : `Θα εξοφλήσετε κατά την παράδοση.`) : null,
    ``,
    `Δείτε την παραγγελία σας: ${ctx.orderUrl}`,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

/**
 * Sent when the owner marks an order «Παραδόθηκε» with the dialog's tick on:
 * a short thank-you and the Google review ask, now that the customer has
 * the goods. Worded for every delivery kind (courier, the shop's own
 * delivery, pickup), so it never says how the order arrived.
 */
export function deliveredThankYouHtml(order: OrderEmailData, ctx: { storeName: string; contact: Contact; orderUrl: string }): string {
  const body = `
    <h1 style="margin:0 0 4px;font-size:22px;font-weight:700;color:${INK}">Ευχαριστούμε για την προτίμησή σας!</h1>
    <p style="margin:0;font-size:14px;color:${MUTED}">Παραγγελία <strong style="color:${INK}">#${order.orderNumber}</strong></p>
    <p style="margin:16px 0 0;font-size:14px;line-height:1.7;color:${INK}">
      Η παραγγελία σας ολοκληρώθηκε. Ελπίζουμε να είστε ικανοποιημένοι με τις αγορές σας. Για οποιαδήποτε απορία, επικοινωνήστε μαζί μας.
    </p>
    ${reviewBlock(ctx.storeName)}
    <p style="margin:8px 0 0;font-size:12px;color:${MUTED}"><a href="${escapeHtml(ctx.orderUrl)}" style="color:${MUTED};text-decoration:underline">Δείτε την παραγγελία σας</a></p>`;
  return shell({
    previewText: `Ευχαριστούμε για την παραγγελία σας #${order.orderNumber}.`,
    bodyHtml: body,
    storeName: ctx.storeName,
    contact: ctx.contact,
  });
}

export function deliveredThankYouText(order: OrderEmailData, ctx: { storeName: string; orderUrl: string }): string {
  return [
    `Ευχαριστούμε για την προτίμησή σας!`,
    ``,
    `Παραγγελία #${order.orderNumber}`,
    ``,
    `Η παραγγελία σας ολοκληρώθηκε. Ελπίζουμε να είστε ικανοποιημένοι με τις αγορές σας.`,
    ``,
    `Η γνώμη σας είναι σημαντική για εμάς — αν μείνατε ικανοποιημένοι από την εμπειρία σας στο ${ctx.storeName}, θα χαρούμε πολύ να μοιραστείτε την αξιολόγησή σας στο Google:`,
    GOOGLE_REVIEW_URL,
    ``,
    `Δείτε την παραγγελία σας: ${ctx.orderUrl}`,
  ].join("\n");
}

/**
 * Sent when the owner cancels an order with «Ενημέρωση του πελάτη» ticked
 * (the default). Lists what was cancelled so the customer can tell which
 * order it was.
 */
export function cancellationHtml(order: OrderEmailData, ctx: { storeName: string; contact: Contact }): string {
  // A cash-on-delivery order normally has no money to return — unless it
  // was already paid (delivered, then cancelled).
  const paidNote =
    order.paymentMethod === "cod" && order.paymentStatus !== "paid"
      ? ""
      : ` Αν έχετε ήδη πληρώσει, θα επικοινωνήσουμε μαζί σας για την επιστροφή των χρημάτων.`;
  const body = `
    <h1 style="margin:0 0 4px;font-size:22px;font-weight:700;color:${INK}">Η παραγγελία σας ακυρώθηκε</h1>
    <p style="margin:0 0 20px;font-size:14px;color:${MUTED}">Παραγγελία <strong style="color:${INK}">#${order.orderNumber}</strong> · ${escapeHtml(order.createdAtFormatted)}</p>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:${INK}">Η παραγγελία σας ακυρώθηκε.${paidNote}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${order.items.map(productRow).join("")}</table>
    ${summaryBlock(order)}
    <p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:${MUTED}">
      Για οποιαδήποτε απορία, επικοινωνήστε μαζί μας${ctx.contact.phone ? ` στο ${escapeHtml(ctx.contact.phone)}` : ""}.
    </p>`;
  return shell({
    previewText: `Η παραγγελία σας #${order.orderNumber} ακυρώθηκε.`,
    bodyHtml: body,
    storeName: ctx.storeName,
    contact: ctx.contact,
  });
}

export function cancellationText(order: OrderEmailData, ctx: { contact: Contact }): string {
  return [
    `Η παραγγελία σας #${order.orderNumber} ακυρώθηκε.`,
    order.paymentMethod === "cod" && order.paymentStatus !== "paid" ? null : `Αν έχετε ήδη πληρώσει, θα επικοινωνήσουμε μαζί σας για την επιστροφή των χρημάτων.`,
    ``,
    ...order.items.map((i) => `${i.title} × ${i.quantity} — ${money(i.lineTotalCents)}`),
    `Σύνολο: ${money(order.totalCents)}`,
    ``,
    `Για οποιαδήποτε απορία, επικοινωνήστε μαζί μας${ctx.contact.phone ? ` στο ${ctx.contact.phone}` : ""}.`,
  ]
    .filter((l) => l !== null)
    .join("\n");
}
