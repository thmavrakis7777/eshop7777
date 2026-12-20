import Link from "next/link";
import { getMarketingConsentCount, listCustomers } from "@/lib/admin/customers";
import { getAdminUser } from "@/lib/admin/auth";
import {
  Badge,
  EmptyState,
  LinkedRow,
  MobileList,
  MobileRow,
  PageHeader,
  Table,
  Td,
  Th,
  formatDate,
  money,
} from "@/components/admin/ui/primitives";

export const metadata = { title: "Πελάτες" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AdminCustomersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);

  const [{ customers, total, perPage }, consent, admin] = await Promise.all([
    listCustomers({ q, page }),
    getMarketingConsentCount(),
    getAdminUser(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  // Paging keeps the search — otherwise page 2 of a search is page 2 of everything.
  const pageHref = (n: number) =>
    `/admin/customers?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) }).toString()}`;

  return (
    <>
      <PageHeader
        title="Πελάτες"
        description={`${total} ${total === 1 ? "πελάτης" : "πελάτες"} · ${consent.consented} με συγκατάθεση marketing`}
        action={
          // Owner-only, like the route behind it. A plain <a>: it downloads
          // a file, there is no page to prefetch.
          admin?.role === "owner" && total > 0 ? (
            <a
              download
              href="/admin/customers/export"
              className="inline-flex items-center rounded-md border border-border px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface"
            >
              Εξαγωγή σε Excel
            </a>
          ) : undefined
        }
      />

      <form method="get" className="mb-5 flex flex-wrap gap-2 sm:flex-nowrap">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Email, όνομα ή τηλέφωνο…"
          aria-label="Αναζήτηση πελατών"
          className="min-w-0 flex-1 basis-full sm:min-w-[16rem] sm:basis-auto rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-ink"
        />
        <button type="submit" className="rounded-md border border-border px-3.5 py-2 text-sm hover:bg-surface">
          Αναζήτηση
        </button>
        {q && (
          <Link href="/admin/customers" className="px-2 py-2 text-sm text-ink-muted hover:text-ink">
            Καθαρισμός
          </Link>
        )}
      </form>

      {customers.length === 0 ? (
        <EmptyState
          title={q ? "Κανένας πελάτης δεν ταιριάζει" : "Δεν υπάρχουν πελάτες ακόμα"}
          description={
            q
              ? "Δοκίμασε διαφορετική αναζήτηση."
              : "Οι πελάτες εμφανίζονται εδώ μόλις κάνουν την πρώτη τους παραγγελία ή δημιουργήσουν λογαριασμό."
          }
        />
      ) : (
        <>
          <MobileList>
            {customers.map((c) => (
              <MobileRow key={c.id} href={`/admin/customers/${c.id}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-medium text-ink">{c.name || c.email || "—"}</span>
                  <span className="shrink-0 font-medium tabular-nums text-ink">{money(c.totalSpentCents)}</span>
                </div>
                <div className="truncate text-xs text-ink-muted">
                  {[c.phone, c.name ? c.email : null].filter(Boolean).join(" · ")}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                  {c.hasAccount ? <Badge tone="info">Λογαριασμός</Badge> : <Badge>Επισκέπτης</Badge>}
                  {c.noPickupAt && <Badge tone="danger">Δεν παραλαμβάνει</Badge>}
                  {!c.isActive && <Badge tone="danger">Ανενεργός</Badge>}
                  {c.marketingConsent && <Badge tone="success">Marketing</Badge>}
                  <span>
                    {c.orderCount} {c.orderCount === 1 ? "παραγγελία" : "παραγγελίες"} · {formatDate(c.createdAt)}
                  </span>
                </div>
              </MobileRow>
            ))}
          </MobileList>
          <Table hideOnPhone>
            <thead>
              <tr>
                <Th>Πελάτης</Th>
                <Th>Τύπος</Th>
                <Th align="right">Παραγγελίες</Th>
                <Th align="right">Σύνολο αγορών</Th>
                <Th>Εγγραφή</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <LinkedRow key={c.id} href={`/admin/customers/${c.id}`}>
                  <Td>
                    <div className="font-medium text-ink">{c.name || "—"}</div>
                    <div className="text-xs text-ink-muted">{c.email}</div>
                    {c.phone && <div className="text-xs text-ink-muted tabular-nums">{c.phone}</div>}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {c.hasAccount ? <Badge tone="info">Λογαριασμός</Badge> : <Badge>Επισκέπτης</Badge>}
                      {c.noPickupAt && <Badge tone="danger">Δεν παραλαμβάνει</Badge>}
                      {!c.isActive && <Badge tone="danger">Ανενεργός</Badge>}
                      {c.marketingConsent && <Badge tone="success">Marketing</Badge>}
                    </div>
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {c.orderCount}
                  </Td>
                  <Td align="right" className="font-medium tabular-nums">
                    {money(c.totalSpentCents)}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-muted">{formatDate(c.createdAt)}</Td>
                </LinkedRow>
              ))}
            </tbody>
          </Table>
          {totalPages > 1 && (
            <nav className="mt-5 flex items-center justify-between text-sm" aria-label="Σελιδοποίηση">
              <span className="text-ink-muted">
                Σελίδα {page} από {totalPages}
              </span>
              <div className="flex gap-2">
                {page > 1 && (
                  <Link
                    href={pageHref(page - 1)}
                    className="rounded-md border border-border px-3 py-1.5 hover:bg-surface"
                  >
                    Προηγούμενη
                  </Link>
                )}
                {page < totalPages && (
                  <Link
                    href={pageHref(page + 1)}
                    className="rounded-md border border-border px-3 py-1.5 hover:bg-surface"
                  >
                    Επόμενη
                  </Link>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </>
  );
}
