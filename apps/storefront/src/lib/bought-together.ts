/**
 * «Συνήθως αγοράζεται μαζί» — the owner's own pairings, from what customers
 * in the shop actually buy together (not computed from orders). Keyed by the
 * product's own category slug (the leaf category it sits in), valued by the
 * companions' product codes in display order, so every product of that
 * category — including ones added later — shows the same companions under
 * its add-to-cart button (BoughtTogether.tsx).
 *
 * Code-level on purpose while there are only a few pairings; if the owner
 * wants to manage these themselves, this moves to the dashboard.
 */
const COMPANIONS_BY_CATEGORY: Record<string, string[]> = {
  // Κουζινάκια Πετρογκάζ Οικιακά → Σετ ρυθμιστής χαμηλής πίεσης 30mbar με
  // λάστιχο 1,5m: a household stove needs a regulator and hose to connect.
  "oikiaka-kouzinakia-petrogkaz": ["00047"],
  // High-pressure stoves and professional burners → the two high-pressure
  // regulator sets with hose, (Β) 0-3bar and (Α) 0.5-4bar.
  "kouzinakia-ypsilis-piesis": ["00048", "00049"],
  "epaggelmatika-flogistra": ["00048", "00049"],
  // Πιστόλια Νερού → the hose quick connectors, 1/2" and 3/4": a spray gun
  // needs one to click onto the hose (owner, 2026-12-29).
  "pistolia-nerou": ["00160", "00161"],
};

// Garden hoses sold by the roll. Listed by code, not by category: the spiral
// hose sets (00106, 00107) share the category but come with their own
// fittings (owner, 2026-12-29).
const GARDEN_HOSES = ["00163", "00164", "00165", "00166", "00167"];
// The 1/2" connection set first (a hose needs it to reach the tap), then the
// two wall holders and the reel.
const GARDEN_HOSE_COMPANIONS = ["00162", "00158", "00157", "00101"];

/**
 * Pairings of single products, by product code, for when the rest of the
 * category doesn't share them. They win over the category's list.
 */
const COMPANIONS_BY_CODE: Record<string, string[]> = {
  // Ρακόρ βρύσης 3/4" ↔ ταχυσύνδεσμοι λαστίχου 1/2" and 3/4": they click
  // onto the tap fitting. The connectors also suggest two spray guns, one
  // plastic and one heavy-duty metal (owner, 2026-12-29).
  "00159": ["00160", "00161"],
  "00160": ["00159", "00102", "00105"],
  "00161": ["00159", "00102", "00105"],
  // Garden hoses ↔ hose reel.
  ...Object.fromEntries(GARDEN_HOSES.map((code) => [code, GARDEN_HOSE_COMPANIONS])),
  "00101": GARDEN_HOSES,
};

export function companionCodesFor(product: { code: string | null; categoryHandle?: string }): string[] {
  return (
    (product.code && COMPANIONS_BY_CODE[product.code]) ||
    (product.categoryHandle && COMPANIONS_BY_CATEGORY[product.categoryHandle]) ||
    []
  );
}
