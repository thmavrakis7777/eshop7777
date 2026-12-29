import Link from "next/link";
import type { SalesFunnel } from "@/lib/admin/dashboard";
import { Card, SectionTitle, formatDate } from "@/components/admin/ui/primitives";
import { trafficSourceLabel } from "@/lib/traffic-source";
import type { PlacesUsage } from "@/lib/places-usage";

/**
 * This month's Google address-suggestion calls against our own cap
 * (lib/places-usage.ts). At the cap suggestions pause until the 1st and the
 * customer types the address, so the owner is never billed.
 */
function PlacesUsageCard({ usage }: { usage: PlacesUsage }) {
  const rows = [
    { label: "Αναζητήσεις διεύθυνσης", value: usage.autocomplete },
    { label: "Διευθύνσεις που διάλεξαν", value: usage.details },
  ];
  const full = rows.some((r) => r.value >= usage.cap);
  const n = (v: number) => v.toLocaleString("el-GR");
  return (
    <Card>
      <div className="text-xs font-semibold uppercase text-ink-muted">Προτάσεις διεύθυνσης Google · μήνας</div>
      <ul className="mt-3 flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 text-ink">{r.label}</span>
              <span className="shrink-0 tabular-nums text-ink">
                <span className="font-semibold">{n(r.value)}</span>
                <span className="text-xs text-ink-muted"> / {n(usage.cap)}</span>
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-surface">
              <div
                className={`h-2 rounded-full ${r.value >= usage.cap ? "bg-danger" : "bg-accent"}`}
                style={{ width: `${Math.min(r.value / usage.cap, 1) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-muted">
        {full
          ? "Έφτασε το όριο: οι προτάσεις σταμάτησαν ως την 1η του μήνα και οι πελάτες γράφουν τη διεύθυνση μόνοι τους. Χωρίς χρέωση."
          : "Δωρεάν έως το όριο. Αν φτάσει, οι προτάσεις σταματούν ως την 1η του μήνα, χωρίς χρέωση."}
      </p>
    </Card>
  );
}

/** The steps as bars. With a few dozen carts a month the counts matter more than the percentages, so both are shown. */
export function FunnelSteps({ funnel }: { funnel: SalesFunnel }) {
  const { reached } = funnel;
  const steps = [
    { label: "Έβαλαν προϊόν στο καλάθι", value: reached.cart },
    { label: "Άνοιξαν το checkout", value: reached.checkout },
    { label: "Έδωσαν email", value: reached.email },
    { label: "Έδωσαν διεύθυνση", value: reached.address },
    { label: "Διάλεξαν τρόπο αποστολής", value: reached.shipping },
    { label: "Ολοκλήρωσαν παραγγελία", value: reached.completed },
  ];
  const top = Math.max(reached.cart, 1);
  const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "–");

  return (
    <Card className="min-w-0">
      {reached.cart === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">Κανένα καλάθι σε αυτό το διάστημα.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {steps.map((s, i) => (
            <li key={s.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 text-ink">{s.label}</span>
                <span className="shrink-0 tabular-nums text-ink">
                  {i > 0 && (
                    <span className="mr-2 text-xs text-ink-muted">
                      {pct(s.value, steps[i - 1].value)}
                      <span className="max-sm:sr-only"> του προηγούμενου</span>
                    </span>
                  )}
                  <span className="font-semibold">{s.value}</span>
                </span>
              </div>
              <div aria-hidden className="mt-1 h-2 rounded-full bg-surface">
                <div className="h-2 rounded-full bg-accent" style={{ width: `${(s.value / top) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 text-xs text-ink-muted">
        {!funnel.checkoutTracked
          ? "Το «Άνοιξαν το checkout» μόλις άρχισε να μετράει: ως τώρα δείχνει μόνο όσους έδωσαν email. "
          : funnel.checkoutTrackedSince
            ? `Το «Άνοιξαν το checkout» μετράει από ${formatDate(funnel.checkoutTrackedSince)}: πριν, δείχνει μόνο όσους έδωσαν email. `
            : ""}
        Μετράει όλους, με ή χωρίς cookies, και τα δικά σας καλάθια. Οι παραγγελίες που διαγράψατε δεν μετράνε.
      </p>
    </Card>
  );
}

/** «Πορεία πωλήσεων» on the dashboard (see getSalesFunnel). */
export function SalesFunnelCard({ funnel, placesUsage }: { funnel: SalesFunnel; placesUsage: PlacesUsage }) {
  return (
    <section className="mt-8 min-w-0">
      <SectionTitle
        hint={
          <span className="flex gap-2">
            {[30, 90].map((d) => (
              <Link
                key={d}
                href={`/admin?periodos=${d}`}
                className={d === funnel.days ? "font-semibold text-ink" : "text-ink-muted hover:text-accent"}
              >
                {d} ημέρες
              </Link>
            ))}
          </span>
        }
      >
        Πορεία πωλήσεων
      </SectionTitle>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <FunnelSteps funnel={funnel} />
          <Link
            href={`/admin/insights?days=${funnel.days}`}
            className="mt-3 inline-block text-sm text-ink underline underline-offset-2 hover:text-accent"
          >
            Πού σταμάτησαν και γιατί
          </Link>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-0">
            <div className="px-5 pt-4 text-xs font-semibold uppercase text-ink-muted">Έμειναν στο καλάθι</div>
            {funnel.stuckProducts.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-muted">Κανένα εγκαταλελειμμένο καλάθι.</p>
            ) : (
              <ul className="divide-y divide-border">
                {funnel.stuckProducts.map((p) => (
                  <li key={`${p.slug}-${p.title}`} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
                    <span className="min-w-0 truncate text-sm text-ink">{p.title}</span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-muted" title="καλάθια · από αυτά στο checkout">
                      {p.carts} καλ.{p.atCheckout > 0 && ` · ${p.atCheckout} checkout`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-0">
            <div className="px-5 pt-4 text-xs font-semibold uppercase text-ink-muted">Από πού ήρθαν οι παραγγελίες</div>
            {funnel.orderSources.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-muted">Καμία παραγγελία σε αυτό το διάστημα.</p>
            ) : (
              <ul className="divide-y divide-border">
                {funnel.orderSources.map((s) => (
                  <li key={s.source ?? "none"} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
                    <span className="min-w-0 truncate text-sm text-ink">{trafficSourceLabel(s.source)}</span>
                    <span className="shrink-0 text-sm tabular-nums text-ink-muted">{s.orders}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <PlacesUsageCard usage={placesUsage} />
        </div>
      </div>
    </section>
  );
}
