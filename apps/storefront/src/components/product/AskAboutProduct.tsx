"use client";

import { WhatsAppIcon, PhoneIcon } from "@/components/ui/Icons";
import { telHref } from "@/components/layout/PhoneOrders";
import { useColourSelection } from "@/components/product/ColourSelection";
import { buildProductQuestionWhatsappUrl } from "@/lib/whatsapp";

/**
 * One quiet line under the PDP's delivery/returns/payment list for a shopper who wants
 * to be sure before buying (does this regulator fit?). WhatsApp opens with
 * the product, its code and the chosen colour already written. Uses the same
 * site-wide numbers as StockInquiryNotice; a number that isn't set drops its
 * link, and with neither the line isn't rendered.
 */
export function AskAboutProduct({
  title,
  code,
  whatsappPhone,
  contactPhone,
}: {
  title: string;
  code: string | null;
  whatsappPhone: string | null;
  contactPhone: string | null;
}) {
  const colour = useColourSelection()?.selected;
  if (!whatsappPhone && !contactPhone) return null;

  const linkClass =
    "inline-flex items-center gap-1.5 py-1 font-medium text-ink underline-offset-4 hover:underline";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="w-full text-ink-muted">Έχετε απορία; Ρωτήστε μας:</span>
      {whatsappPhone && (
        <a
          href={buildProductQuestionWhatsappUrl(whatsappPhone, title, colour?.code ?? code, colour?.title)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ερώτηση στο WhatsApp για το προϊόν ${title}`}
          className={linkClass}
        >
          <WhatsAppIcon className="h-4 w-4" />
          WhatsApp
        </a>
      )}
      {contactPhone && (
        <a href={telHref(contactPhone)} aria-label={`Κλήση στο ${contactPhone}`} className={linkClass}>
          <PhoneIcon className="h-4 w-4" />
          {contactPhone}
        </a>
      )}
    </div>
  );
}
