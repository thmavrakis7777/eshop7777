import type { ProductCharacteristics as Characteristics } from "@/lib/types";
import { formatCm, formatDimensions, formatWeight } from "@/lib/format";

// Own labeled section (not folded into the existing delivery/returns/
// payment metadata block) — a dedicated <h2> is what makes this real,
// crawlable PDP content rather than an unlabeled aside. Renders nothing at
// all when `characteristics` is null, which is the honest state for every
// real product today — see PRODUCT_CARD_WISHLIST_PDP_SPEC.md §4 for why
// this ships empty rather than with invented specs.
//
// Brand comes in separately (it lives on Product, not in the attribute
// set) and leads the list when entered — for hardware it is often what a
// shopper checks first. Unbranded stock shows no row, never the store name.
export function ProductCharacteristics({
  characteristics,
  brand,
}: {
  characteristics: Characteristics | null;
  brand?: string;
}) {
  if (!characteristics && !brand) return null;

  // A round product (diameter set, 0053) is described by «Διάμετρος» and
  // «Ύψος» on their own rows — a lone «Διαστάσεις: 19 εκ.» never says which
  // measure it is. Every other product keeps the one Μ × Π × Υ line.
  const diameter = characteristics?.diameterCm;
  const dimensions = characteristics && diameter == null ? formatDimensions(characteristics) : null;
  const rows: Array<[string, string]> = [
    brand ? (["Μάρκα", brand] as [string, string]) : null,
    characteristics?.material ? (["Υλικό", characteristics.material] as [string, string]) : null,
    characteristics?.weightGrams != null
      ? (["Βάρος", formatWeight(characteristics.weightGrams)] as [string, string])
      : null,
    diameter != null ? (["Διάμετρος", formatCm(diameter)] as [string, string]) : null,
    diameter != null && characteristics?.heightCm != null
      ? (["Ύψος", formatCm(characteristics.heightCm)] as [string, string])
      : null,
    dimensions ? (["Διαστάσεις", dimensions] as [string, string]) : null,
    characteristics?.originCountry ? (["Χώρα προέλευσης", characteristics.originCountry] as [string, string]) : null,
  ].filter((row): row is [string, string] => row !== null);

  if (rows.length === 0) return null;

  return (
    // Placed by the product page's grid: right column on computers, after the
    // description on phones.
    <section className="mt-4 min-w-0 self-start md:col-start-2 md:row-start-3 md:mt-6 md:border-t md:border-border md:pt-6 xl:col-start-3 xl:row-start-2">
      <h2 className="font-display text-xl text-ink md:text-base">Χαρακτηριστικά</h2>
      {/* Two columns, each value right beside its label (owner, 2026-10-03)
          — the values used to sit at the far right edge, a long eye-jump
          away from what they describe. The label column is as wide as its
          longest label; `contents` keeps each dt/dd pair grouped in the
          markup while the grid lines them up. */}
      <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 border-t border-border pt-6 text-sm md:mt-3 md:border-t-0 md:pt-0">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
