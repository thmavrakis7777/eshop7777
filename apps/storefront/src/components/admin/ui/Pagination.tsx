import Link from "next/link";
import { pageNumbers } from "@/lib/admin/pagination";

const BOX =
  "inline-flex h-9 min-w-8 items-center justify-center rounded-md border px-1 text-sm sm:min-w-9 sm:px-2 tabular-nums transition-colors duration-120";

/** «1 2 3 … 7» under an admin list. `href` keeps the list's own filters. */
export function Pagination({
  page,
  perPage,
  total,
  href,
}: {
  page: number;
  perPage: number;
  total: number;
  href: (page: number) => string;
}) {
  const totalPages = Math.ceil(total / perPage);
  if (totalPages <= 1) return null;
  const from = (page - 1) * perPage + 1;
  const arrow = (to: number, label: string, sign: string) =>
    to >= 1 && to <= totalPages ? (
      <Link href={href(to)} aria-label={label} className={`${BOX} border-border hover:bg-surface`}>
        {sign}
      </Link>
    ) : (
      <span aria-hidden className={`${BOX} border-border opacity-40`}>
        {sign}
      </span>
    );

  return (
    <nav
      className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 text-sm"
      aria-label="Σελιδοποίηση"
    >
      <span className="text-ink-muted tabular-nums">
        {from}–{Math.min(page * perPage, total)} από {total}
      </span>
      <div className="flex flex-wrap gap-1">
        {arrow(page - 1, "Προηγούμενη σελίδα", "‹")}
        {pageNumbers(page, totalPages).map((n, i) =>
          n === null ? (
            <span key={`gap-${i}`} aria-hidden className="inline-flex h-9 w-5 items-center justify-center text-ink-muted">
              …
            </span>
          ) : (
            <Link
              key={n}
              href={href(n)}
              aria-label={`Σελίδα ${n}`}
              aria-current={n === page ? "page" : undefined}
              className={`${BOX} ${
                n === page ? "border-ink bg-ink font-medium text-bg" : "border-border text-ink hover:bg-surface"
              }`}
            >
              {n}
            </Link>
          )
        )}
        {arrow(page + 1, "Επόμενη σελίδα", "›")}
      </div>
    </nav>
  );
}
