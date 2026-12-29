import { normalizeSearchText } from "@/lib/search";

/**
 * The words of an admin search: accents and case folded, and the Greek
 * ending dropped from longer words, so «γλάστρα» also finds «Γλάστρες» and
 * «Παπαδόπουλος» finds «Παπαδοπούλου». Codes, emails and short words stay
 * exactly as typed.
 */
export function searchWords(q: string | undefined): string[] {
  return normalizeSearchText(q ?? "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 8)
    .map((word) => {
      if (!/^[α-ω]+$/.test(word)) return word;
      const stem = word.replace(/(?:ων|[αεηιουωσ]+)$/, "");
      return stem.length >= 4 ? stem : word;
    });
}
