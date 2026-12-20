import Link from "next/link";
import { listOrders, type OrderStatus, type PaymentStatus } from "@/lib/admin/orders";
import {
  EmptyState, LinkedRow, MobileList, MobileRow, PageHeader, StatusBadge, Table, Td, Th, formatDateTime, money,
} from "@/components/admin/ui/primitives";

export const metadata = { title: "Παραγγελίες" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AdminOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const status = (one(sp.status) ?? "all") as OrderStatus | "all";
  const paymentStatus = (one(sp.payment) ?? "all") as PaymentStatus | "all";
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);
  // Set by DeleteOrderControls after a successful permanent deletion — the
  // order itself is gone by the time we land here, so there's nothing left
  // to refresh/link back to; this is purely a "here's what just happened"
  // confirmation, the same role a toast would play if this codebase had one.
  const deletedOrderNumber = one(sp.deleted);

  const { orders, total, perPage } = await listOrders({ q, status, paymentStatus, page });
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const hasFilters = Boolean(q || status !== "all" || paymentStatus !== "all");

  // Paging keeps the current filters — otherwise page 2 of a search is page 2 of everything.
  const pageHref = (n: number) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (status !== "all") next.set("status", status);
    if (paymentStatus !== "all") next.set("payment", paymentStatus);
    next.set("page", String(n));
    return `/admin/orders?${next.toString()}`;
  };

  return (
    <>
      <PageHeader title="Παραγγελίες" description={`${total} ${total === 1 ? "παραγγελία" : "παραγγελίες"}`} />

      {deletedOrderNumber && (
        <p role="status" className="mb-5 rounded-md border border-success/30 bg-success/5 px-4 py-2.5 text-sm text-success">
          Η παραγγελία #{deletedOrderNumber} διαγράφηκε οριστικά.
        </p>
      )}

      <form method="get" className="mb-5 flex flex-wrap items-center gap-2">
        <input
          type="search" name="q" defaultValue={q}
          placeholder="Αριθμός παραγγελίας, email ή όνομα…"
          aria-label="Αναζήτηση παραγγελιών"
          className="min-w-0 flex-1 basis-full sm:min-w-[16rem] sm:basis-auto rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-ink"
        />
        <select name="status" defaultValue={status} aria-label="Κατάσταση"
          className="rounded-md border border-border bg-bg px-2.5 py-2 text-sm">
          <option value="all">Κάθε κατάσταση</option>
          <option value="pending">Σε αναμονή</option>
          <option value="confirmed">Επιβεβαιωμένη</option>
          <option value="processing">Σε επεξεργασία</option>
          <option value="shipped">Απεστάλη</option>
          <option value="delivered">Παραδόθηκε</option>
          <option value="cancelled">Ακυρωμένη</option>
        </select>
        <select name="payment" defaultValue={paymentStatus} aria-label="Πληρωμή"
          className="rounded-md border border-border bg-bg px-2.5 py-2 text-sm">
          <option value="all">Κάθε πληρωμή</option>
          <option value="unpaid">Απλήρωτη</option>
          <option value="paid">Πληρωμένη</option>
          <option value="refunded">Επιστροφή</option>
        </select>
        <button type="submit" className="rounded-md border border-border px-3.5 py-2 text-sm hover:bg-surface">
          Εφαρμογή
        </button>
        {hasFilters && (
          <Link href="/admin/orders" className="px-2 text-sm text-ink-muted hover:text-ink">Καθαρισμός</Link>
        )}
      </form>

      {orders.length === 0 ? (
        <EmptyState
          title={hasFilters ? "Καμία παραγγελία δεν ταιριάζει" : "Καμία παραγγελία ακόμα"}
          description={
            hasFilters
              ? "Δοκίμασε διαφορετικά φίλτρα."
              : "Μόλις γίνει η πρώτη παραγγελία στο κατάστημα, θα εμφανιστεί εδώ."
          }
        />
      ) : (
        <>
          <MobileList>
            {orders.map((o) => (
              <MobileRow key={o.id} href={`/admin/orders/${o.id}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium tabular-nums text-ink">#{o.orderNumber}</span>
                  <span className="font-medium tabular-nums text-ink">{money(o.totalCents)}</span>
                </div>
                <div className="mt-0.5 truncate text-sm text-ink">{o.customerName || o.email || "—"}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                  <StatusBadge value={o.status} kind="order" />
                  <StatusBadge value={o.paymentStatus} kind="payment" />
                  {o.noPickup && <span className="inline-flex items-center rounded-sm bg-danger/10 px-1.5 py-0.5 text-xs font-medium text-danger">Δεν παραλαμβάνει</span>}
                  <span>{formatDateTime(o.createdAt)}</span>
                </div>
              </MobileRow>
            ))}
          </MobileList>
          <Table hideOnPhone>
            <thead>
              <tr>
                <Th>Αριθμός</Th><Th>Πελάτης</Th><Th>Ημερομηνία</Th>
                <Th>Κατάσταση</Th><Th>Πληρωμή</Th><Th align="right">Σύνολο</Th><Th />
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <LinkedRow key={o.id} href={`/admin/orders/${o.id}`}>
                  <Td className="font-medium tabular-nums">#{o.orderNumber}</Td>
                  <Td>
                    <div className="text-ink">{o.customerName || "—"}</div>
                    <div className="text-xs text-ink-muted">{o.email}</div>
                    {o.noPickup && <div className="mt-1"><span className="inline-flex items-center rounded-sm bg-danger/10 px-1.5 py-0.5 text-xs font-medium text-danger">Δεν παραλαμβάνει</span></div>}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(o.createdAt)}</Td>
                  <Td><StatusBadge value={o.status} kind="order" /></Td>
                  <Td><StatusBadge value={o.paymentStatus} kind="payment" /></Td>
                  <Td align="right" className="font-medium tabular-nums">{money(o.totalCents)}</Td>
                </LinkedRow>
              ))}
            </tbody>
          </Table>
          {totalPages > 1 && (
            <nav className="mt-5 flex items-center justify-between text-sm" aria-label="Σελιδοποίηση">
              <span className="text-ink-muted">Σελίδα {page} από {totalPages}</span>
              <div className="flex gap-2">
                {page > 1 && (
                  <Link href={pageHref(page - 1)} className="rounded-md border border-border px-3 py-1.5 hover:bg-surface">
                    Προηγούμενη
                  </Link>
                )}
                {page < totalPages && (
                  <Link href={pageHref(page + 1)} className="rounded-md border border-border px-3 py-1.5 hover:bg-surface">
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
