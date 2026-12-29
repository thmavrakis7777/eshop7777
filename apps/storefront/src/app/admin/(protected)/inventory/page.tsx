import Link from "next/link";
import { listInventory } from "@/lib/admin/taxonomy";
import { InventoryTable } from "@/components/admin/InventoryTable";
import { FilterForm } from "@/components/admin/ui/FilterForm";
import { Pagination } from "@/components/admin/ui/Pagination";
import { EmptyState, PageHeader } from "@/components/admin/ui/primitives";

export const metadata = { title: "Απόθεμα" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AdminInventoryPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const view = (one(sp.view) ?? "all") as "all" | "low" | "out";
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);
  const { rows, total, perPage } = await listInventory({ q, view, page });
  const pageHref = (n: number) =>
    `/admin/inventory?${new URLSearchParams({
      ...(view !== "all" ? { view } : {}),
      ...(q ? { q } : {}),
      page: String(n),
    }).toString()}`;

  const tabs = [
    { key: "all", label: "Όλα" },
    { key: "low", label: "Χαμηλό (≤5)" },
    { key: "out", label: "Εξαντλημένα" },
  ] as const;

  return (
    <>
      <PageHeader
        title="Απόθεμα"
        description="Γρήγορη επεξεργασία αποθέματος για κάθε παραλλαγή, χωρίς να ανοίξεις το προϊόν."
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={`/admin/inventory${t.key === "all" ? "" : `?view=${t.key}`}`}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                view === t.key ? "bg-surface-strong font-medium text-ink" : "text-ink-muted hover:bg-surface"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>
        <FilterForm action="/admin/inventory" className="ml-auto flex gap-2">
          {view !== "all" && <input type="hidden" name="view" value={view} />}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Τίτλος, κωδικός ή barcode…"
            aria-label="Αναζήτηση αποθέματος"
            className="w-56 rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-ink"
          />
          <button type="submit" className="rounded-md border border-border px-3.5 py-2 text-sm hover:bg-surface">
            Αναζήτηση
          </button>
        </FilterForm>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title={view === "out" ? "Κανένα εξαντλημένο προϊόν" : view === "low" ? "Κανένα προϊόν με χαμηλό απόθεμα" : "Δεν βρέθηκαν προϊόντα"}
          description={view === "all" ? "Δοκίμασε διαφορετική αναζήτηση." : "Καλά νέα."}
        />
      ) : (
        <>
          {/* Keyed by filter and page so each starts a fresh table — its
              row order is frozen at mount (see InventoryTable). */}
          <InventoryTable key={`${view}:${q}:${page}`} rows={rows} />
          <Pagination page={page} perPage={perPage} total={total} href={pageHref} />
        </>
      )}
    </>
  );
}
