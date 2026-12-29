/**
 * Decides which searches are worth recording, out of everything the live
 * search box sees while someone types (SearchBox.tsx). «τη», «τηγ» and
 * «τηγάνι» are one search, and it is «τηγάνι» — so only the longest version
 * is kept, until the visitor starts on a different word, opens a result, or
 * closes the box. One request per finished search, none per keystroke.
 */
export type SearchRecorder = {
  /** Suggestions for `term` were shown. */
  settled(term: string): void;
  /** The search is over; `term` is the exact final text when it is known. */
  finish(term?: string, opened?: boolean): void;
};

export function createSearchRecorder(send: (term: string, opened: boolean) => void): SearchRecorder {
  let pending: string | null = null;

  return {
    settled(term) {
      if (pending === null || term.startsWith(pending)) {
        pending = term;
      } else if (!pending.startsWith(term)) {
        send(pending, false);
        pending = term;
      }
      // else: deleting letters. Keep the full word — it may be the one that
      // found nothing, which is exactly the search worth knowing about.
    },
    finish(term, opened = false) {
      if (term && pending !== null && !pending.startsWith(term) && !term.startsWith(pending)) {
        send(pending, false);
      }
      const last = term ?? pending;
      pending = null;
      if (last) send(last, opened);
    },
  };
}

/**
 * Should this text be stored at all? An email, a phone or a tax number typed
 * in the wrong box is personal data and is dropped. Product codes (5 digits)
 * and barcodes (8 or 13) are real searches.
 */
export function isRecordableTerm(term: string): boolean {
  if (term.length < 2 || term.length > 60) return false;
  if (!/[\p{L}\p{N}]/u.test(term) || term.includes("@")) return false;
  const digits = term.replace(/[\s+().-]/g, "");
  return !/^\d{9,12}$/.test(digits);
}
