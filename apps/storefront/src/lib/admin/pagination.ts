/**
 * The page numbers to show: first, last and the ones around the current
 * page, `null` where numbers are skipped («…»). Up to seven pages (one row on a phone) are listed
 * in full. A gap of one page shows that page instead of dots.
 */
export function pageNumbers(page: number, totalPages: number): Array<number | null> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const wanted = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((n) => n >= 1 && n <= totalPages)
    .sort((a, b) => a - b);
  const out: Array<number | null> = [];
  for (const n of wanted) {
    const prev = out.at(-1);
    if (prev != null && n - prev === 2) out.push(n - 1);
    else if (prev != null && n - prev > 2) out.push(null);
    out.push(n);
  }
  return out;
}
