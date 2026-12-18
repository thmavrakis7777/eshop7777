import Link from "next/link";
import type { SalesFunnel } from "@/lib/admin/dashboard";
import { Card, SectionTitle } from "@/components/admin/ui/primitives";
import { trafficSourceLabel } from "@/lib/traffic-source";

/**
 * «Πορεία πωλήσεων» on the dashboard (see getSalesFunnel). Plain bars and
 * numbers: with a few dozen carts a month, the counts matter more than the
 * percentages, so both are shown.
 */
export function SalesFunnelCard({ funnel }: { funnel: SalesFunnel }) {
  const steps = [
    { label: "Έβαλαν προϊόν στο καλάθι", value: funnel.withItems },
    { label: "Ξεκίνησαν το checkout (έδωσαν email)", value: funnel.withEmail },
    { label: "Έδωσαν διεύθυνση", value: funnel.withAddress },
    { label: "Ολοκλήρωσαν παραγγελία", value: funnel.completed },
  ];
  const top = Math.max(funnel.withItems, 1);
  const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "–");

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
        <Card className="min-w-0 lg:col-span-2">
          {funnel.withItems === 0 ? (
            <p className="py-6 text-center text-sm text-ink-muted">Κανένα καλάθι σε αυτό το διάστημα.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {steps.map((s, i) => (
                <li key={s.label}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 text-ink">{s.label}</span>
                    <span className="shrink-0 tabular-nums text-ink">
                      <span className="font-semibold">{s.value}</span>
                      {i > 0 && <span className="ml-2 text-xs text-ink-muted">{pct(s.value, steps[i - 1].value)} του προηγούμενου</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-surface">
                    <div className="h-2 rounded-full bg-accent" style={{ width: `${(s.value / top) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-4 text-xs text-ink-muted">
            Μετράει όλους τους επισκέπτες, με ή χωρίς cookies. Περιλαμβάνει και δικές σας δοκιμές, αν κάνατε.
          </p>
        </Card>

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
        </div>
      </div>
    </section>
  );
}
