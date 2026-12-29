import Link from "next/link";
import type { ReactNode } from "react";
import { getSalesFunnel, type SalesFunnel } from "@/lib/admin/dashboard";
import { getInsights, type SearchTerm } from "@/lib/admin/insights";
import { FunnelSteps } from "@/components/admin/SalesFunnelCard";
import { Card, PageHeader, SectionTitle, StatCard, money } from "@/components/admin/ui/primitives";

export const metadata = { title: "Στατιστικά" };

const PERIODS = [7, 30, 90];

export default async function AdminInsightsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const requested = Number((await searchParams).days);
  const days = PERIODS.includes(requested) ? requested : 30;
  const [data, funnel] = await Promise.all([getInsights(days), getSalesFunnel(days)]);
  const lost = funnel.stopped.filter((s) => s.carts > 0);
  const lostCents = lost.reduce((sum, s) => sum + s.valueCents, 0);

  return (
    <>
      <PageHeader
        title="Στατιστικά"
        description="Πού χάνονται πωλήσεις, τι ψάχνουν και τι θέλουν οι πελάτες."
        action={
          <nav aria-label="Διάστημα" className="flex gap-1">
            {PERIODS.map((d) => (
              <Link
                key={d}
                href={`/admin/insights?days=${d}`}
                aria-current={d === days ? "page" : undefined}
                className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                  d === days ? "bg-surface-strong font-medium text-ink" : "text-ink-muted hover:bg-surface"
                }`}
              >
                {d} ημέρες
              </Link>
            ))}
          </nav>
        }
      />

      <div className="mb-10 grid gap-x-6 gap-y-8 lg:grid-cols-2">
        <section className="min-w-0">
          <SectionTitle>Πορεία πωλήσεων</SectionTitle>
          <FunnelSteps funnel={funnel} />
        </section>
        <div className="flex min-w-0 flex-col gap-8">
          <section>
            <SectionTitle hint={lost.length > 0 ? `${money(lostCents)} σε καλάθια` : undefined}>
              Πού σταμάτησαν
            </SectionTitle>
            <BarList
              empty="Κανένα εγκαταλελειμμένο καλάθι σε αυτό το διάστημα."
              rows={lost.map((s) => ({
                key: s.stage, label: STOPPED_AT[s.stage], href: null, value: s.carts, detail: money(s.valueCents),
              }))}
            />
          </section>
          <section>
            <SectionTitle>Τι τους εμπόδισε στο checkout</SectionTitle>
            <BarList
              empty="Κανένα πρόβλημα στο checkout σε αυτό το διάστημα."
              rows={data.issues.map((i) => ({ key: i.code, label: i.label, href: null, value: i.count, detail: null }))}
            />
          </section>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3">
        <StatCard label="Αναζητήσεις στο κατάστημα" value={data.searches.toLocaleString("el-GR")} />
        <StatCard
          label="Δεν βρήκαν τίποτα"
          value={data.notFoundSearches.toLocaleString("el-GR")}
          hint={
            data.searches > 0
              ? `${Math.round((data.notFoundSearches / data.searches) * 100)}% των αναζητήσεων`
              : undefined
          }
          tone={data.notFoundSearches > 0 ? "warning" : "neutral"}
        />
      </div>

      <div className="grid gap-x-6 gap-y-8 lg:grid-cols-2">
        <section className="min-w-0">
          <SectionTitle>Τι ψάχνουν</SectionTitle>
          <TermList terms={data.topTerms} empty="Καμία αναζήτηση ακόμα σε αυτό το διάστημα." />
        </section>

        <section className="min-w-0">
          <SectionTitle>Έψαξαν και δεν βρήκαν</SectionTitle>
          <TermList terms={data.notFound} empty="Καμία αναζήτηση χωρίς αποτέλεσμα σε αυτό το διάστημα." />
          <p className="mt-3 text-xs text-ink-muted">
            Αν το έχεις με άλλο όνομα, πρόσθεσε τη λέξη στα{" "}
            <Link href="/admin/settings/search" className="text-ink underline underline-offset-2">
              συνώνυμα
            </Link>
            . Αν δεν το έχεις, είναι ιδέα για νέο προϊόν.
          </p>
        </section>

        <section className="min-w-0">
          <SectionTitle>Τι βάζουν στο καλάθι</SectionTitle>
          <BarList
            empty="Κανένα καλάθι σε αυτό το διάστημα."
            rows={data.wanted.map((p) => ({
              key: `${p.id}-${p.title}`,
              label: p.title,
              href: p.id ? `/admin/products/${p.id}` : null,
              value: p.carts + p.orders,
              detail: p.orders > 0 ? `${p.orders} ${p.orders === 1 ? "παραγγελία" : "παραγγελίες"}` : "χωρίς παραγγελία",
            }))}
          />
        </section>

        <div className="flex min-w-0 flex-col gap-8">
          <section>
            <SectionTitle hint="Τώρα">Περιμένουν να ξαναέρθει</SectionTitle>
            <BarList
              empty="Κανείς δεν περιμένει ειδοποίηση για εξαντλημένο προϊόν."
              rows={data.waiting.map((p) => ({
                key: p.id, label: p.title, href: `/admin/products/${p.id}`, value: p.people, detail: null,
              }))}
            />
          </section>
          <section>
            <SectionTitle hint="Πελάτες με λογαριασμό">Στα αγαπημένα</SectionTitle>
            <BarList
              empty="Κανένα προϊόν στα αγαπημένα ακόμα."
              rows={data.wishlisted.map((p) => ({
                key: p.id, label: p.title, href: `/admin/products/${p.id}`, value: p.people, detail: null,
              }))}
            />
          </section>
        </div>
      </div>
    </>
  );
}

const STOPPED_AT: Record<SalesFunnel["stopped"][number]["stage"], string> = {
  cart: "Στο καλάθι, πριν το checkout",
  checkout: "Άνοιξαν το checkout, δεν έδωσαν email",
  email: "Έδωσαν email, όχι διεύθυνση",
  address: "Έδωσαν διεύθυνση, δεν διάλεξαν αποστολή",
  shipping: "Τα είχαν όλα έτοιμα, δεν παρήγγειλαν",
};

function TermList({ terms, empty }: { terms: SearchTerm[]; empty: string }) {
  return (
    <BarList
      empty={empty}
      rows={terms.map((t) => ({
        key: t.term,
        label: t.term,
        // What the customer saw, in the shop itself.
        href: `/anazitisi?q=${encodeURIComponent(t.term)}`,
        value: t.searches,
        detail:
          t.results === 0
            ? null
            : `${t.results} ${t.results === 1 ? "προϊόν" : "προϊόντα"}${
                t.opened > 0 ? ` · ${t.opened} ${t.opened === 1 ? "άνοιξε" : "άνοιξαν"} πρόταση` : ""
              }`,
      }))}
    />
  );
}

type BarRow = { key: string; label: string; href: string | null; value: number; detail: ReactNode };

/** A ranked list with one-colour bars; every figure is printed, so the bar is only a visual aid. */
function BarList({ rows, empty }: { rows: BarRow[]; empty: string }) {
  if (rows.length === 0) {
    return (
      <Card>
        <p className="py-3 text-center text-sm text-ink-muted">{empty}</p>
      </Card>
    );
  }
  const top = Math.max(...rows.map((r) => r.value), 1);
  return (
    <Card>
      <ol className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              {r.href ? (
                <Link href={r.href} prefetch={false} className="min-w-0 truncate text-ink hover:text-accent">
                  {r.label}
                </Link>
              ) : (
                <span className="min-w-0 truncate text-ink">{r.label}</span>
              )}
              <span className="shrink-0 font-semibold tabular-nums text-ink">{r.value}</span>
            </div>
            <div aria-hidden className="mt-1 h-1.5 rounded-full bg-surface">
              <div className="h-1.5 rounded-full bg-accent" style={{ width: `${(r.value / top) * 100}%` }} />
            </div>
            {r.detail && <div className="mt-1 text-xs text-ink-muted tabular-nums">{r.detail}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
