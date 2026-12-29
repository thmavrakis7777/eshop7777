import Link from "next/link";
import { countDynamicCollections } from "@/lib/admin/products";
import { listCategoryTree } from "@/lib/admin/taxonomy";
import { getEmptyListingCategoryIds } from "@/lib/data/categories";
import { getNewArrivalWindowDays } from "@/lib/db/catalog";
import { CategoryManager } from "@/components/admin/CategoryManager";
import { DynamicCollections } from "@/components/admin/DynamicCollections";
import { PageHeader } from "@/components/admin/ui/primitives";

export const metadata = { title: "Κατηγορίες" };

export default async function AdminCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  // Set by the quick search: opens the list already narrowed to one category.
  const rawQ = (await searchParams).q;
  const q = (Array.isArray(rawQ) ? rawQ[0] : rawQ) ?? "";
  const [categories, dynamicCounts, newArrivalWindowDays, hiddenFromSearchIds] = await Promise.all([
    listCategoryTree(),
    countDynamicCollections(),
    getNewArrivalWindowDays(),
    getEmptyListingCategoryIds(),
  ]);
  const topLevel = categories.filter((c) => c.depth === 0).length;

  return (
    <>
      <PageHeader
        title="Κατηγορίες"
        description={
          <>
            {categories.length} κατηγορίες, {topLevel} στο πρώτο επίπεδο. Η σειρά εδώ καθορίζει τη
            σειρά των υποκατηγοριών μέσα σε κάθε γονική κατηγορία. Για τη σειρά των κύριων
            κατηγοριών στη μπάρα του καταστήματος, χρησιμοποίησε τη{" "}
            <Link href="/admin/content/navigation" className="underline underline-offset-2">
              Πλοήγηση
            </Link>
            .
          </>
        }
      />
      <DynamicCollections counts={dynamicCounts} newArrivalWindowDays={newArrivalWindowDays} />
      <section>
        <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-ink">
          Κατηγορίες προϊόντων
        </h2>
        <p className="mb-3 text-xs text-ink-muted">
          Χειροκίνητες — εσύ αποφασίζεις ποιο προϊόν ανήκει πού.
        </p>
        <CategoryManager key={q} initialSearch={q} categories={categories} hiddenFromSearchIds={hiddenFromSearchIds} />
      </section>
    </>
  );
}
