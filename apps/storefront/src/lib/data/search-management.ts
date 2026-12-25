import { isSameWord, normalizeSearchText, searchTokens } from "@/lib/search";

// Synonym expansion. The synonym *groups* now come from SQL
// (lib/db/catalog.ts's getSearchSynonymGroups) and search boost/hide flags
// are plain columns on shop.product, so the two fetch helpers that used to
// live here are gone — this file is down to the one piece of pure logic.

// A group with many terms in a long query must not multiply without end.
const MAX_VARIANTS = 12;

/**
 * The query itself, plus one variant per synonym: with the group
 * «γκαζάκι, καμινέτο», "γκαζάκια ασφαλείας" also searches "καμινέτο
 * ασφαλείας". A term counts wherever it stands in the query and in any
 * inflection (isSameWord), ignoring case and accents.
 */
export function expandQueryWithSynonyms(query: string, groups: string[][]): string[] {
  const queryWords = searchTokens(normalizeSearchText(query));
  const variants = new Set([query]);

  for (const group of groups) {
    const terms = group.map((term) => searchTokens(normalizeSearchText(term))).filter((t) => t.length > 0);
    for (const term of terms) {
      const start = queryWords.findIndex((_, i) =>
        term.every((word, j) => i + j < queryWords.length && isSameWord(word, queryWords[i + j]))
      );
      if (start === -1) continue;
      for (const other of terms) {
        if (other === term || variants.size >= MAX_VARIANTS) continue;
        variants.add([...queryWords.slice(0, start), ...other, ...queryWords.slice(start + term.length)].join(" "));
      }
    }
  }
  return [...variants];
}
