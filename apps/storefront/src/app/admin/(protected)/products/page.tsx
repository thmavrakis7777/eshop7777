import Link from "next/link";
import {
  PRODUCT_GAPS,
  listCategoryOptions,
  listCollectionOptions,
  listProducts,
  type ProductGap,
} from "@/lib/admin/products";
import { ProductListTable } from "@/components/admin/ProductListTable";
import { FilterForm } from "@/components/admin/ui/FilterForm";
import { Pagination } from "@/components/admin/ui/Pagination";
import { ButtonLink, EmptyState, PageHeader } from "@/components/admin/ui/primitives";

export const metadata = { title: "Προϊόντα" };

/**
 * Filters live in the URL, not in component state: every view is linkable,
 * the back button works, and an operator can bookmark "out of stock, sorted
 * by name" without the app needing a concept of saved views.
 */
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

export default async function AdminProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const status = (one(sp.status) ?? "all") as "all" | "active" | "inactive";
  const stock = (one(sp.stock) ?? "all") as "all" | "low" | "out";
  const sort = (one(sp.sort) ?? "newest") as "newest" | "title" | "price-asc" | "price-desc" | "stock-asc";
  const categoryId = one(sp.category) || undefined;
  // Dynamic collections: the same membership rules the storefront uses, so
  // this list is exactly what /prosfores and /nea-afiksi will show.
  const rawDynamic = one(sp.dynamic);
  const dynamic = rawDynamic === "sale" || rawDynamic === "new" ? rawDynamic : undefined;
  const rawMissing = one(sp.missing) as ProductGap | undefined;
  const missing = rawMissing && PRODUCT_GAPS.includes(rawMissing) ? rawMissing : undefined;
  const rawPerPage = Number(one(sp.per));
  const per = rawPerPage === 50 || rawPerPage === 100 ? rawPerPage : 25;
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);

  const [{ products, total, perPage }, categories, collections] = await Promise.all([
    listProducts({ q, status, stock, categoryId, dynamic, missing, sort, page, perPage: per }),
    listCategoryOptions(),
    listCollectionOptions(),
  ]);

  const hasFilters = Boolean(q || status !== "all" || stock !== "all" || categoryId || dynamic || missing);

  // Paging keeps every filter; the form above the list sets them all at once.
  const pageHref = (n: number) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (status !== "all") next.set("status", status);
    if (stock !== "all") next.set("stock", stock);
    if (categoryId) next.set("category", categoryId);
    if (dynamic) next.set("dynamic", dynamic);
    if (missing) next.set("missing", missing);
    if (sort !== "newest") next.set("sort", sort);
    if (per !== 25) next.set("per", String(per));
    if (n > 1) next.set("page", String(n));
    return `/admin/products?${next.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Προϊόντα"
        description={`${total} ${total === 1 ? "προϊόν" : "προϊόντα"}${hasFilters ? " με τα τρέχοντα φίλτρα" : ""}`}
        action={
          <ButtonLink href="/admin/products/new" variant="primary">
            Νέο προϊόν
          </ButtonLink>
        }
      />

      {dynamic && (
        <div className="mb-5 rounded-lg border border-accent/30 bg-accent/5 p-4">
          <p className="text-sm font-medium text-ink">
            {dynamic === "sale" ? "ΠΡΟΣΦΟΡΕΣ" : "ΝΕΕΣ ΑΦΙΞΕΙΣ"} — αυτόματη κατηγορία
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {dynamic === "sale"
              ? "Δείχνει τα προϊόντα με τιμή προσφοράς χαμηλότερη από την κανονική. Άλλαξε την τιμή ενός προϊόντος και μπαίνει ή βγαίνει αυτόματα — δεν προστίθενται χειροκίνητα."
              : "Δείχνει τα προϊόντα των τελευταίων 30 ημερών, με τα νεότερα πρώτα, μαζί με όσα έχεις σημάνει ως «Νέο»."}
          </p>
          <Link
            href="/admin/products"
            className="mt-2 inline-block text-xs text-ink underline underline-offset-2"
          >
            Καθαρισμός φίλτρου
          </Link>
        </div>
      )}

      <FilterForm action="/admin/products" className="mb-5 flex flex-wrap items-center gap-2">
        {dynamic && <input type="hidden" name="dynamic" value={dynamic} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Τίτλος, κωδικός, barcode ή μάρκα…"
          aria-label="Αναζήτηση προϊόντων"
          className="min-w-0 flex-1 basis-full sm:min-w-[16rem] sm:basis-auto rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-ink"
        />
        <Select name="status" value={status} label="Κατάσταση">
          <option value="all">Όλες οι καταστάσεις</option>
          <option value="active">Ενεργά</option>
          <option value="inactive">Ανενεργά</option>
        </Select>
        <Select name="stock" value={stock} label="Απόθεμα">
          <option value="all">Κάθε απόθεμα</option>
          <option value="low">Χαμηλό (≤5)</option>
          <option value="out">Εξαντλημένα</option>
        </Select>
        <Select name="category" value={categoryId ?? ""} label="Κατηγορία">
          <option value="">Όλες οι κατηγορίες</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {"— ".repeat(c.depth)}
              {c.name}
            </option>
          ))}
        </Select>
        <Select name="sort" value={sort} label="Ταξινόμηση">
          <option value="newest">Νεότερα πρώτα</option>
          <option value="title">Αλφαβητικά</option>
          <option value="price-asc">Τιμή ↑</option>
          <option value="price-desc">Τιμή ↓</option>
          <option value="stock-asc">Απόθεμα ↑</option>
        </Select>
        <Select name="missing" value={missing ?? ""} label="Τι λείπει">
          <option value="">Τι λείπει…</option>
          <option value="ean">Χωρίς barcode</option>
          <option value="weight">Χωρίς βάρος</option>
          <option value="image">Χωρίς φωτογραφία</option>
          <option value="description">Χωρίς περιγραφή</option>
          <option value="seo">Χωρίς SEO</option>
        </Select>
        <Select name="per" value={String(per)} label="Προϊόντα ανά σελίδα">
          <option value="25">25 ανά σελίδα</option>
          <option value="50">50 ανά σελίδα</option>
          <option value="100">100 ανά σελίδα</option>
        </Select>
        <button
          type="submit"
          className="rounded-md border border-border px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface"
        >
          Αναζήτηση
        </button>
        {hasFilters && (
          <Link href="/admin/products" className="px-2 text-sm text-ink-muted hover:text-ink">
            Καθαρισμός
          </Link>
        )}
      </FilterForm>

      {products.length === 0 ? (
        <EmptyState
          title={hasFilters ? "Κανένα προϊόν δεν ταιριάζει" : "Δεν υπάρχουν προϊόντα ακόμα"}
          description={
            hasFilters
              ? "Δοκίμασε διαφορετικά φίλτρα ή καθάρισε την αναζήτηση."
              : "Πρόσθεσε το πρώτο σου προϊόν για να ξεκινήσεις."
          }
          action={
            hasFilters ? (
              <ButtonLink href="/admin/products">Καθαρισμός φίλτρων</ButtonLink>
            ) : (
              <ButtonLink href="/admin/products/new" variant="primary">
                Νέο προϊόν
              </ButtonLink>
            )
          }
        />
      ) : (
        <>
          <ProductListTable products={products} categories={categories} collections={collections} />
          <Pagination page={page} perPage={perPage} total={total} href={pageHref} />
        </>
      )}
    </>
  );
}

function Select({
  name,
  value,
  label,
  children,
}: {
  name: string;
  value: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <select
      name={name}
      defaultValue={value}
      aria-label={label}
      className="rounded-md border border-border bg-bg px-2.5 py-2 text-sm outline-none focus:border-ink"
    >
      {children}
    </select>
  );
}
