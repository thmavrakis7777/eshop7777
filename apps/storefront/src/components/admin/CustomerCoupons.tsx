import Link from "next/link";
import type { CustomerCoupon } from "@/lib/admin/discounts";
import { Badge, EmptyState, StatCard, StatusBadge, formatDate, money } from "@/components/admin/ui/primitives";

const KIND: Record<CustomerCoupon["kind"], string> = {
  newsletter: "Εγγραφή newsletter",
  loyalty: "Επιβράβευση αγοράς",
};

const STATE: Record<CustomerCoupon["state"], { label: string; tone: "success" | "info" | "neutral" }> = {
  used: { label: "Χρησιμοποιήθηκε", tone: "success" },
  unused: { label: "Δεν χρησιμοποιήθηκε", tone: "info" },
  expired: { label: "Έληξε", tone: "neutral" },
  disabled: { label: "Ανενεργό", tone: "neutral" },
};

const FILTERS = [
  { value: "all", label: "Όλα" },
  { value: "used", label: "Χρησιμοποιήθηκαν" },
  { value: "unused", label: "Δεν χρησιμοποιήθηκαν" },
  { value: "expired", label: "Έληξαν" },
] as const;

/** Read-only: who holds each personal coupon, and which order spent it. */
export function CustomerCoupons({ coupons, filter }: { coupons: CustomerCoupon[]; filter: string }) {
  const count = (state: CustomerCoupon["state"]) => coupons.filter((c) => c.state === state).length;
  const active = FILTERS.some((f) => f.value === filter) ? filter : "all";
  const shown = active === "all" ? coupons : coupons.filter((c) => c.state === active);

  if (coupons.length === 0) {
    return (
      <EmptyState
        title="Δεν έχει δοθεί ακόμα κουπόνι"
        description="Εδώ θα βλέπεις κάθε κουπόνι που δίνει αυτόματα το κατάστημα, σε ποιον ανήκει και αν χρησιμοποιήθηκε."
      />
    );
  }

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Δόθηκαν" value={String(coupons.length)} />
        <StatCard label="Χρησιμοποιήθηκαν" value={String(count("used"))} />
        <StatCard label="Δεν χρησιμοποιήθηκαν" value={String(count("unused"))} />
        <StatCard label="Έληξαν" value={String(count("expired"))} />
      </div>

      <nav aria-label="Φίλτρο κουπονιών" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={`/admin/discounts?tab=coupons${f.value === "all" ? "" : `&state=${f.value}`}`}
            aria-current={active === f.value ? "true" : undefined}
            className={`rounded-md border px-3 py-1.5 text-sm ${
              active === f.value ? "border-ink bg-ink text-bg" : "border-border hover:bg-surface"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <EmptyState title="Κανένα κουπόνι σε αυτή την κατάσταση" />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {shown.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:gap-6">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-sm bg-surface-strong px-2 py-0.5 font-mono text-sm font-medium text-ink">
                    {c.code}
                  </code>
                  <Badge tone={STATE[c.state].tone}>{STATE[c.state].label}</Badge>
                </div>
                <p className="mt-1 text-sm break-all text-ink">{c.email}</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {KIND[c.kind]} · −{money(c.valueCents)}
                  {c.minSubtotalCents > 0 && <> για αγορές από {money(c.minSubtotalCents)}</>}
                </p>
              </div>
              <div className="text-xs text-ink-muted md:w-80 md:text-right">
                {c.order ? (
                  <p className="flex flex-wrap items-center gap-2 text-sm text-ink md:justify-end">
                    <Link href={`/admin/orders/${c.order.id}`} className="font-medium underline hover:text-accent">
                      Παραγγελία #{c.order.number}
                    </Link>
                    <StatusBadge value={c.order.status} />
                  </p>
                ) : (
                  c.state === "used" && <p className="text-sm">Η παραγγελία έχει διαγραφεί</p>
                )}
                <p className="mt-0.5">
                  Δόθηκε {formatDate(c.createdAt)}
                  {c.order ? (
                    <> · Χρησιμοποιήθηκε {formatDate(c.order.createdAt)}</>
                  ) : (
                    c.state !== "used" && c.endsAt && <> · {c.state === "expired" ? "Έληξε" : "Λήγει"} {formatDate(c.endsAt)}</>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
