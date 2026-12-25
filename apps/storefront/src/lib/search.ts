// Greek-aware search: normalization, bounded fuzzy matching, and tiered
// ranking — all in plain TypeScript, no dependency. Medusa's own `q` param
// is a database-level ILIKE match: case-insensitive but not accent-
// insensitive, no fuzzy tolerance, no controllable ranking. Greek customers
// routinely type without tonos ("σεντονια" for "Σεντόνια"), so this layer
// sits in front of the (small, cached) product catalog instead — see
// lib/data/products.ts's searchProducts() for where it's used.

// Unicode NFD decomposition splits each accented letter into its base
// letter + a combining diacritical mark, which the regex then strips — a
// robust, general technique, not a hardcoded per-character replacement
// table. `toLowerCase()` handles Greek case folding; the extra sigma fold
// covers a real gap NFD/lowercasing alone doesn't close (word-final "ς" is
// a distinct codepoint from "σ", not an accent variant of it).
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ς/g, "σ")
    .replace(/\s+/g, " ")
    .trim();
}

// Words that carry no meaning in a product search ("λάστιχο για υγραέριο").
// Already normalized: no accents, σ for ς.
const STOP_WORDS = new Set(
  "για με και σε το τα η ο οι τον την τη του τησ των στο στα στη στην απο ενα μια ενασ".split(" ")
);

/** The words of a normalized text, without punctuation or small connecting words. */
export function searchTokens(normalizedText: string): string[] {
  const words = normalizedText.split(/[^\p{L}\p{N}.,/]+/u).filter(Boolean);
  const meaningful = words.filter((w) => !STOP_WORDS.has(w));
  return meaningful.length > 0 ? meaningful : words;
}

// Drops the inflected ending, so "λευκο", "λευκοσ" and "λευκα" share "λευκ".
// Stems under three letters say too little to compare.
function stem(word: string): string | null {
  const s = word.replace(/(?:ων|[αεηιουωσ]+)$/u, "");
  return s.length >= 3 ? s : null;
}

/** Same word in another gender, number or case: "υγραεριο" / "υγραεριου". */
export function isSameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const stemA = stem(a);
  return stemA !== null && stemA === stem(b);
}

const GREEK_TO_LATIN: Record<string, string> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n",
  ξ: "ks", ο: "o", π: "p", ρ: "r", σ: "s", τ: "t", υ: "i", φ: "f", χ: "h", ψ: "ps", ω: "o",
};

/**
 * One spelling by sound for Greek and Greeklish, so "kamineto" meets
 * "καμινετο" and both "mpanio" and "banio" meet "μπανιο". Only used for
 * words typed in Latin letters.
 */
export function soundKey(normalizedWord: string): string {
  return normalizedWord
    .replace(/ου/g, "u")
    .replace(/αι/g, "e")
    .replace(/ει|οι/g, "i")
    .replace(/αυ/g, "av")
    .replace(/ευ/g, "ev")
    .replace(/[α-ω]/g, (c) => GREEK_TO_LATIN[c] ?? c)
    .replace(/ou/g, "u")
    .replace(/ai/g, "e")
    .replace(/ei|oi/g, "i")
    .replace(/ph/g, "f")
    .replace(/ch|x/g, "h")
    .replace(/mp/g, "b")
    .replace(/nt/g, "d")
    .replace(/g[gk]|gk/g, "g")
    .replace(/c/g, "k")
    .replace(/w/g, "o")
    .replace(/y/g, "i");
}

// One typed word against one word of the product: from its start, in another
// inflection, or (Latin letters only) by sound.
function tokenMatchesWord(token: string, word: string): boolean {
  if (word.startsWith(token) || isSameWord(token, word)) return true;
  if (token.length < 3 || !/[a-z]/.test(token)) return false;
  const typed = soundKey(token);
  const actual = soundKey(word);
  return actual.startsWith(typed) || (typed.length >= 5 && actual.startsWith(typed.replace(/[aeiou]s?$/, "")));
}

// Bounded edit distance: returns true only if `a`/`b` are within
// `maxDistance` edits, bailing out early (both on the length gate and mid-
// computation once a whole row already exceeds the bound) rather than
// computing a full distance matrix for an obviously-too-different pair.
function withinLevenshteinDistance(a: string, b: string, maxDistance: number): boolean {
  if (Math.abs(a.length - b.length) > maxDistance) return false;

  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      rowMin = Math.min(rowMin, curr[j]);
    }
    if (rowMin > maxDistance) return false;
    prev = curr;
  }
  return prev[b.length] <= maxDistance;
}

// How many edits a word "forgives" before it stops being a plausible typo of
// the query. Two on a word of up to seven letters made other words out of
// it: "κήπος" found bathroom bins (κάδος), "γκαζάκι" laundry baskets
// (καλάθι) — measured on the live shop, 2026-12-25.
function wordDistanceThreshold(wordLength: number): number {
  return wordLength <= 7 ? 1 : 2;
}

function isTypoOf(token: string, word: string): boolean {
  // Three letters are too few to guess from, and a product code that is one
  // digit off is a different product.
  if (token.length < 4 || /^\d+$/.test(token)) return false;
  return withinLevenshteinDistance(token, word, wordDistanceThreshold(token.length));
}

export type SearchTier =
  | "boosted"
  | "sku-exact"
  | "sku-partial"
  | "title-exact"
  | "title-prefix"
  | "title-main"
  | "title-word"
  | "title-all-words"
  | "brand"
  | "category"
  | "all-words"
  | "fuzzy";

// Lower is better — mirrors the priority order requested for this feature:
// exact SKU, then partial SKU, then increasingly loose title matches,
// then brand, then category, then bounded fuzzy as a last resort. Brand
// sits just under the title tiers: a shopper typing "Calfer" means that
// maker's products, a closer signal than a category name merely containing
// the text, but weaker than the product's own name matching. "boosted" (Admin-
// first platform, Phase H) sits above all of them — an admin-boosted
// product that matches via any tier gets promoted to this one instead of
// blending a numeric score into the ranking, keeping every match
// explainable as "this tier matched" rather than an opaque blended order.
export const SEARCH_TIER_RANK: Record<SearchTier, number> = {
  boosted: -1,
  "sku-exact": 0,
  "sku-partial": 1,
  "title-exact": 2,
  "title-prefix": 3,
  "title-main": 4,
  "title-word": 5,
  "title-all-words": 6,
  brand: 7,
  category: 8,
  "all-words": 9,
  fuzzy: 10,
};

export type SearchIndexEntry = {
  normalizedTitle: string;
  titleWords: string[];
  normalizedSkus: string[];
  normalizedCategoryNames: string[];
  categoryWords: string[];
  // Empty for unbranded stock (Product.brand is never defaulted).
  normalizedBrand: string;
  brandWords: string[];
};

export function buildSearchIndexEntry(input: {
  title: string;
  skus: Array<string | null | undefined>;
  categoryNames: string[];
  brand?: string | null;
}): SearchIndexEntry {
  const normalizedTitle = normalizeSearchText(input.title);
  const normalizedBrand = normalizeSearchText(input.brand ?? "");
  const normalizedCategoryNames = input.categoryNames.map(normalizeSearchText);
  return {
    normalizedTitle,
    titleWords: searchTokens(normalizedTitle),
    normalizedSkus: input.skus.filter((s): s is string => Boolean(s)).map(normalizeSearchText),
    normalizedCategoryNames,
    categoryWords: normalizedCategoryNames.flatMap(searchTokens),
    normalizedBrand,
    brandWords: normalizedBrand.split(" ").filter(Boolean),
  };
}

// Returns the single best matching tier, or null for no match at all.
// Deliberately doesn't blend signals into a fuzzy numeric score — every
// match is explainable as "this tier matched", which is what makes the
// priority order predictable instead of an opaque ranking.
function baseMatchTier(normalizedQuery: string, entry: SearchIndexEntry): SearchTier | null {
  if (!normalizedQuery) return null;

  if (entry.normalizedSkus.some((sku) => sku === normalizedQuery)) return "sku-exact";
  if (entry.normalizedSkus.some((sku) => sku.includes(normalizedQuery))) return "sku-partial";
  if (entry.normalizedTitle === normalizedQuery) return "title-exact";
  if (entry.normalizedTitle.startsWith(normalizedQuery)) return "title-prefix";
  if (entry.titleWords.some((w) => w.startsWith(normalizedQuery))) return "title-word";
  // Whole brand ("calfer gas") or any word of it ("gas"), from its start —
  // same prefix rule as the title tiers above.
  if (
    entry.normalizedBrand &&
    (entry.normalizedBrand.startsWith(normalizedQuery) || entry.brandWords.some((w) => w.startsWith(normalizedQuery)))
  ) {
    return "brand";
  }
  if (entry.normalizedCategoryNames.some((c) => c.includes(normalizedQuery))) return "category";

  return null;
}

// The product is the thing asked for, not a part of it: every typed word is
// in the title, and either the title opens with one of them or the product's
// categories carry them all. "καμινέτα" then lists the stoves before
// «Κεφαλή Μάτι Καμινέτου», "πετρογκάζ" the cookers before their spare parts.
function isMainSubject(normalizedQuery: string, entry: SearchIndexEntry): boolean {
  const tokens = searchTokens(normalizedQuery);
  if (tokens.length === 0 || !tokens.every((t) => entry.titleWords.some((w) => tokenMatchesWord(t, w)))) return false;
  const [firstWord] = entry.titleWords;
  return (
    tokens.some((t) => tokenMatchesWord(t, firstWord)) ||
    tokens.every((t) => entry.categoryWords.some((w) => tokenMatchesWord(t, w)))
  );
}

// Every word typed has to be found, in any order: "λάστιχο για υγραέριο"
// matches «Λάστιχο Υγραερίου Ιταλίας», "λευκό καλάθι" the white basket.
// A word may come from the title, the brand or a category above the product.
function wordsTier(normalizedQuery: string, entry: SearchIndexEntry): SearchTier | null {
  const tokens = searchTokens(normalizedQuery);
  if (tokens.length === 0) return null;

  const inTitle = (t: string) => entry.titleWords.some((w) => tokenMatchesWord(t, w));
  if (tokens.every(inTitle)) return "title-all-words";

  const otherWords = [...entry.brandWords, ...entry.categoryWords, ...entry.normalizedSkus];
  const inAny = (t: string) => inTitle(t) || otherWords.some((w) => tokenMatchesWord(t, w));
  if (tokens.every(inAny)) return "all-words";

  const words = [...entry.titleWords, ...entry.brandWords];
  if (tokens.every((t) => inAny(t) || words.some((w) => isTypoOf(t, w)))) return "fuzzy";

  return null;
}

// isBoosted (Admin-first platform, Phase H): a product an admin marked as
// search-boosted still has to genuinely match the query first — boosting
// only changes *where in the ranking* a real match lands, never manufactures
// a match that wouldn't otherwise exist.
export function matchTier(normalizedQuery: string, entry: SearchIndexEntry, isBoosted = false): SearchTier | null {
  let tier = baseMatchTier(normalizedQuery, entry) ?? wordsTier(normalizedQuery, entry);
  if (tier && SEARCH_TIER_RANK[tier] > SEARCH_TIER_RANK["title-main"] && isMainSubject(normalizedQuery, entry)) {
    tier = "title-main";
  }
  if (tier && isBoosted) return "boosted";
  return tier;
}

/**
 * Among equally good matches: what is on the shelf, then what can be ordered,
 * then sold out — and within each, the owner's best sellers in their order.
 * Never moves a product above a better match.
 */
export function searchPriority(product: {
  isAvailable: boolean;
  variants: Array<{ inventoryQuantity: number }>;
}, bestSellerRank: number | undefined): number {
  const onShelf = product.variants.some((v) => v.inventoryQuantity > 0);
  const stockGroup = !product.isAvailable ? 2 : onShelf ? 0 : 1;
  return stockGroup * 100_000 + (bestSellerRank ?? 99_999);
}

// Generic over the caller's item shape so both the dropdown preview and the
// full /anazitisi results page can share one ranking pass without either
// depending on the other's types. `tieBreak` orders same-tier matches
// (normalized title works well — alphabetical within a tier, in the
// customer's own alphabet since it's already Greek-folded).
// `priority` (lower first) comes before it: which of two equally good
// matches the shop would rather sell — see searchPriority below.
// `query` accepts multiple variants (Admin-first platform, Phase H —
// synonym expansion): each admin-defined synonym group means "try every
// term in the group as if it were the literal query, keep whichever
// yields the best (lowest-rank) tier per item." Still one explainable
// tier per match, just chosen from several candidate queries instead of
// one — not a blended score across them.
export function rankSearchMatches<T>(
  query: string | string[],
  entries: Array<{ entry: SearchIndexEntry; item: T; tieBreak: string; isBoosted?: boolean; priority?: number }>
): T[] {
  const normalizedQueries = (Array.isArray(query) ? query : [query]).map(normalizeSearchText).filter(Boolean);
  if (normalizedQueries.length === 0) return [];

  const matches = entries
    .map(({ entry, item, tieBreak, isBoosted, priority = 0 }) => {
      let bestTier: SearchTier | null = null;
      for (const nq of normalizedQueries) {
        const tier = matchTier(nq, entry, isBoosted);
        if (tier && (bestTier === null || SEARCH_TIER_RANK[tier] < SEARCH_TIER_RANK[bestTier])) {
          bestTier = tier;
        }
      }
      return bestTier ? { item, rank: SEARCH_TIER_RANK[bestTier], priority, tieBreak } : null;
    })
    .filter((m): m is { item: T; rank: number; priority: number; tieBreak: string } => m !== null);

  // Guesses at a typo are only worth showing when nothing really matched.
  const hasRealMatch = matches.some((m) => m.rank < SEARCH_TIER_RANK.fuzzy);
  return matches
    .filter((m) => !hasRealMatch || m.rank < SEARCH_TIER_RANK.fuzzy)
    .sort((a, b) => a.rank - b.rank || a.priority - b.priority || a.tieBreak.localeCompare(b.tieBreak, "el"))
    .map((m) => m.item);
}
