import Link from "next/link";
import { getAdminUser } from "@/lib/admin/auth";
import { getAdminPromoBanner, getAdminSiteSettings, getPdpContentDefaults } from "@/lib/admin/cms";
import { savePromoBannerAction, savePdpContentDefaultsAction, saveSiteSettingsAction } from "@/lib/admin/cms-actions";
import { CmsForm } from "@/components/admin/CmsForm";
import { Card, PageHeader, SectionTitle } from "@/components/admin/ui/primitives";
import { IMAGE_SIZE_HINTS } from "@/lib/admin/image-size-hints";

export const metadata = { title: "Header & Footer" };

const euros = (cents: number | null) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));

export default async function AdminLayoutContentPage() {
  const [admin, settings, banner, pdpContent] = await Promise.all([
    getAdminUser(),
    getAdminSiteSettings(),
    getAdminPromoBanner(),
    getPdpContentDefaults(),
  ]);
  // Carries the VAT rate and free-shipping threshold — owner-only
  // (saveSiteSettingsAction requireOwner), unlike the promo banner below
  // (still requireAdmin — marketing copy, not revenue-affecting config).
  const isOwner = admin?.role === "owner";

  return (
    <>
      <PageHeader
        title="Header & Footer"
        description="Ό,τι εμφανίζεται σε κάθε σελίδα του καταστήματος: μπάρα ανακοινώσεων, στοιχεία επικοινωνίας, social και υποσέλιδο."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <section>
            <SectionTitle hint="Πάνω από το header">Μπάρα ανακοίνωσης</SectionTitle>
            {!isOwner ? (
              <Card>
                <p className="text-sm text-ink-muted">
                  Αυτές οι ρυθμίσεις (συμπεριλαμβανομένου του ΦΠΑ και του ορίου δωρεάν μεταφορικών) είναι
                  διαθέσιμες μόνο στους ιδιοκτήτες. Ο δικός σου ρόλος είναι «Προσωπικό».
                </p>
              </Card>
            ) : (
            <Card>
              <CmsForm
                action={saveSiteSettingsAction}
                values={{ ...settings, freeShippingThreshold: euros(settings.freeShippingThresholdCents), defaultVatRate: String(settings.defaultVatRate) }}
                fields={[
                  {
                    name: "announcementText",
                    label: "Κείμενο ανακοίνωσης",
                    type: "text",
                    hint: "Εναλλάσσεται αυτόματα με το κουπόνι εγγραφής 5€. Άφησέ το κενό για να μην εμφανίζεται καθόλου η μπάρα.",
                    placeholder: "Δωρεάν μεταφορικά για παραγγελίες άνω των 50€",
                  },
                  {
                    name: "cartMessage",
                    label: "Μήνυμα στο καλάθι",
                    type: "text",
                    hint: "Εμφανίζεται στο καλάθι, όχι στο checkout.",
                  },
                  {
                    name: "freeShippingThreshold",
                    label: "Όριο δωρεάν μεταφορικών (€)",
                    type: "number",
                    hint: "Χρησιμοποιείται στη μπάρα προόδου του καλαθιού.",
                  },
                  // Every other field on the singleton must round-trip, or
                  // saving this form would blank the ones it does not show.
                  {
                    name: "storeName",
                    label: "Όνομα καταστήματος",
                    type: "text",
                    hint: "Αλλάζει παντού: header, footer, τίτλος σελίδας, δομημένα δεδομένα και emails.",
                  },
                  {
                    name: "defaultSeoTitle",
                    label: "Προεπιλεγμένος τίτλος SEO",
                    type: "text",
                    hint: "Ο τίτλος της αρχικής και το «| Όνομα» που μπαίνει σε κάθε άλλη σελίδα. Κενό = αυτόματο από το όνομα καταστήματος.",
                  },
                  {
                    name: "defaultSeoDescription",
                    label: "Προεπιλεγμένη περιγραφή SEO",
                    type: "textarea",
                    rows: 2,
                    hint: "Χρησιμοποιείται όπου δεν έχει οριστεί δική της περιγραφή.",
                  },
                  { name: "footerTagline", label: "Σύντομη περιγραφή (υποσέλιδο)", type: "textarea", rows: 2 },
                  { name: "contactPhone", label: "Τηλέφωνο", type: "tel" },
                  {
                    name: "phoneOrdersEnabled",
                    label: "Εμφάνιση τηλεφωνικών παραγγελιών στο header",
                    type: "checkbox",
                    hint: "Χρησιμοποιεί το «Τηλέφωνο» παραπάνω. Χρειάζεται και τα δύο για να εμφανιστεί.",
                  },
                  {
                    name: "phoneOrdersLabel",
                    label: "Ετικέτα τηλεφωνικών παραγγελιών",
                    type: "text",
                    placeholder: "Τηλεφωνικές παραγγελίες",
                    hint: "Κενό = «Τηλεφωνικές παραγγελίες».",
                  },
                  { name: "contactEmail", label: "Email επικοινωνίας", type: "email" },
                  { name: "contactAddress", label: "Διεύθυνση", type: "text" },
                  {
                    name: "whatsappPhone",
                    label: "Αριθμός WhatsApp",
                    type: "tel",
                    placeholder: "306912345678",
                    hint: "Διεθνής μορφή, χωρίς κενά ή +. Χρησιμοποιείται για το κουμπί WhatsApp όταν ζητηθεί ποσότητα μεγαλύτερη από το διαθέσιμο απόθεμα. Κενό = δεν εμφανίζεται το κουμπί.",
                  },
                  {
                    name: "stockInquiryMessage",
                    label: "Μήνυμα μη διαθέσιμης ποσότητας",
                    type: "textarea",
                    rows: 2,
                    placeholder: "Η ζητούμενη ποσότητα δεν είναι διαθέσιμη. Επικοινωνήστε μαζί μας για μεγαλύτερη ποσότητα.",
                    hint: "Εμφανίζεται στη σελίδα προϊόντος, στο καλάθι και στο checkout όταν η ζητούμενη ποσότητα ξεπερνά το διαθέσιμο απόθεμα, μαζί με τα κουμπιά WhatsApp/Κλήση. Κενό = χρησιμοποιείται το προεπιλεγμένο μήνυμα.",
                  },
                  {
                    name: "businessHours",
                    label: "Ώρες λειτουργίας",
                    type: "text",
                    placeholder: "Δευ-Παρ 09:00-14:00 & 17:30-21:00, Σάβ 09:00-14:00, Κυρ Κλειστά",
                    hint: "Εμφανίζεται όπως το γράψεις. Αν ακολουθεί αυτή τη μορφή (ημέρες, μετά ώρες ΩΩ:ΛΛ-ΩΩ:ΛΛ), δηλώνεται και στη Google ως ωράριο του καταστήματος.",
                  },
                  { name: "facebookUrl", label: "Facebook URL", type: "url" },
                  { name: "instagramUrl", label: "Instagram URL", type: "url" },
                  { name: "tiktokUrl", label: "TikTok URL", type: "url" },
                  {
                    name: "logoPath",
                    label: "Λογότυπο",
                    type: "text",
                    hint: IMAGE_SIZE_HINTS.branding.logo,
                  },
                  {
                    name: "faviconPath",
                    label: "Favicon",
                    type: "text",
                    hint: IMAGE_SIZE_HINTS.branding.favicon,
                  },
                  {
                    name: "ogImagePath",
                    label: "Εικόνα κοινοποίησης (OG image)",
                    type: "text",
                    hint: IMAGE_SIZE_HINTS.branding.ogImage,
                  },
                  {
                    name: "defaultVatRate",
                    label: "Συντελεστής ΦΠΑ (%)",
                    type: "number",
                    hint: "Ο κανονικός ελληνικός συντελεστής είναι 24%. Οι τιμές περιλαμβάνουν ΦΠΑ.",
                  },
                  {
                    name: "loyaltyRewardExpiryDays",
                    label: "Διάρκεια ισχύος κουπονιού πιστότητας (ημέρες)",
                    type: "number",
                    hint: "Το κουπόνι 5€ που πιστώνεται σε λογαριασμό πελάτη μετά από παραγγελία άνω των 50€. Ισχύει για αγορές από 60€ και ακυρώνεται μαζί με την παραγγελία. Άφησέ το κενό για απεριόριστη ισχύ.",
                  },
                  {
                    name: "newArrivalWindowDays",
                    label: "Όριο ημερών για «Νέες αφίξεις»",
                    type: "number",
                    hint: "Πόσες ημέρες μετά τη δημιουργία ένα προϊόν εμφανίζεται αυτόματα ως νέο (ΝΕΕΣ ΑΦΙΞΕΙΣ).",
                  },
                  {
                    name: "legalCompanyName",
                    label: "Επωνυμία επιχείρησης (νομική)",
                    type: "text",
                    hint: "Η επίσημη εταιρική επωνυμία, όπως αναγράφεται στο ΓΕΜΗ — μπορεί να διαφέρει από το «Όνομα καταστήματος». Εμφανίζεται στους Όρους Χρήσης, την Πολιτική Απορρήτου και παρόμοιες σελίδες.",
                  },
                  { name: "vatNumber", label: "ΑΦΜ", type: "text" },
                  { name: "gemiNumber", label: "Αριθμός ΓΕΜΗ", type: "text" },
                ]}
              />
            </Card>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-6">
          <section>
            <SectionTitle hint="Κάτω από το header">Promo banner</SectionTitle>
            <Card>
              <CmsForm
                action={savePromoBannerAction}
                values={{ ...banner, endsAt: banner.endsAt ? banner.endsAt.slice(0, 10) : "" }}
                fields={[
                  { name: "headline", label: "Τίτλος", type: "text" },
                  { name: "body", label: "Κείμενο", type: "textarea", rows: 2 },
                  { name: "ctaLabel", label: "Κείμενο κουμπιού", type: "text" },
                  { name: "ctaHref", label: "Σύνδεσμος κουμπιού", type: "text", placeholder: "/prosfores" },
                  {
                    name: "endsAt",
                    label: "Λήγει",
                    type: "date",
                    hint: "Μετά την ημερομηνία αυτή το banner κρύβεται αυτόματα.",
                  },
                  { name: "isPublished", label: "Δημοσιευμένο", type: "checkbox" },
                ]}
              />
            </Card>
          </section>

          <section>
            <SectionTitle hint="Στη σελίδα κάθε προϊόντος, κάτω από το κουμπί «Προσθήκη στο καλάθι»">
              Πληροφορίες προϊόντος
            </SectionTitle>
            <Card>
              <p className="mb-4 text-xs text-ink-muted">
                Προεπιλογή για όλα τα προϊόντα. Μπορείς να ορίσεις διαφορετικό κείμενο για συγκεκριμένο προϊόν
                από την επεξεργασία του.
              </p>
              <CmsForm
                action={savePdpContentDefaultsAction}
                values={pdpContent}
                fields={[
                  { name: "pdpDeliveryText", label: "Παράδοση", type: "text" },
                  { name: "pdpReturnsText", label: "Επιστροφές", type: "text" },
                  { name: "pdpPaymentText", label: "Πληρωμή", type: "text" },
                ]}
              />
            </Card>
          </section>

          <section>
            <SectionTitle>Μενού πλοήγησης</SectionTitle>
            <Card>
              <p className="text-sm text-ink-muted">
                Το μενού του καταστήματος παράγεται αυτόματα από τις{" "}
                <Link href="/admin/categories" className="text-ink underline underline-offset-2">
                  κατηγορίες
                </Link>{" "}
                — η σειρά και η ονομασία τους εκεί καθορίζουν τι βλέπει ο πελάτης. Έτσι δεν υπάρχει
                περίπτωση το μενού να δείχνει κατηγορία που δεν υπάρχει.
              </p>
            </Card>
          </section>
        </div>
      </div>
    </>
  );
}
