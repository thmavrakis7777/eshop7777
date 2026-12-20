import Link from "next/link";
import { sql } from "@/lib/db/client";
import { getBestSellerProductsPaged } from "@/lib/db/catalog";
import { resetBestSellerOrderAction, saveBestSellerOrderAction } from "@/lib/admin/taxonomy-actions";
import { formatPrice } from "@/lib/format";
import { CategoryProductOrder, type OrderableProduct } from "@/components/admin/CategoryProductOrder";
import { EmptyState, PageHeader } from "@/components/admin/ui/primitives";

export const metadata = { title: "Σειρά Best Sellers" };

/**
 * The order of the products ticked «Best sellers» — the homepage «Best
 * Sellers» rail, /best-sellers («Προεπιλογή») and a showcase set to «Best
 * sellers» all follow it. Same editor as a category's «Σειρά προϊόντων».
 */
export default async function BestSellerOrderPage() {
  // Exactly the storefront's list, but in the owner's intended order: the
  // storefront drops sold-out products to the end for now, the editor
  // doesn't, so saving never bakes a temporary stock-out into the order.
  const [{ products }, placedRows] = await Promise.all([
    getBestSellerProductsPaged({ sort: "title-asc", limit: 1000 }),
    sql<{ id: string; best_seller_position: number }[]>`
      SELECT id, best_seller_position FROM shop.product
       WHERE is_best_seller AND best_seller_position IS NOT NULL`,
  ]);
  const position = new Map(placedRows.map((r) => [r.id, r.best_seller_position]));

  const ordered = products
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const pa = position.get(a.p.id);
      const pb = position.get(b.p.id);
      if (pa !== undefined && pb !== undefined) return pa - pb;
      if (pa !== undefined) return -1;
      if (pb !== undefined) return 1;
      return a.i - b.i;
    })
    .map(({ p }): OrderableProduct => ({
      id: p.id,
      title: p.title,
      code: p.code,
      imageUrl: p.imageUrl,
      price: p.priceRange ? `από ${formatPrice(p.priceRange.min)}` : formatPrice(p.price),
      isAvailable: p.isAvailable,
      isPlaced: position.has(p.id),
    }));

  const hasSavedOrder = ordered.some((p) => p.isPlaced);

  return (
    <>
      <PageHeader
        title="Σειρά Best Sellers"
        breadcrumb={[{ label: "Προϊόντα", href: "/admin/products" }, { label: "Σειρά Best Sellers" }]}
        description="Η σειρά των Best Sellers στην αρχική σελίδα και στη σελίδα /best-sellers. Ποια προϊόντα είναι Best Sellers το ορίζεις στον επεξεργαστή του προϊόντος, με το «Best sellers» στην Κατάσταση."
      />
      {ordered.length === 0 ? (
        <EmptyState
          title="Δεν υπάρχουν Best Sellers"
          description="Τσέκαρε το «Best sellers» στην Κατάσταση των προϊόντων που θέλεις, από τα Προϊόντα."
        />
      ) : (
        <>
          <CategoryProductOrder
            // Reset the editor's local state to what's stored after a save/reset.
            key={ordered.filter((p) => p.isPlaced).map((p) => p.id).join(",")}
            saveAction={saveBestSellerOrderAction}
            resetAction={resetBestSellerOrderAction}
            automaticOrder="αλφαβητικά"
            products={ordered}
            hasSavedOrder={hasSavedOrder}
          />
          <p className="mt-6 text-sm text-ink-muted">
            <Link href="/best-sellers" target="_blank" className="underline underline-offset-2">
              Δείτε τη σελίδα Best Sellers στο κατάστημα
            </Link>
          </p>
        </>
      )}
    </>
  );
}
