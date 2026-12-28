import Link from "next/link";
import { listCustomerCoupons, listDiscounts } from "@/lib/admin/discounts";
import { CustomerCoupons } from "@/components/admin/CustomerCoupons";
import { DiscountManager } from "@/components/admin/DiscountManager";
import { PageHeader } from "@/components/admin/ui/primitives";

export const metadata = { title: "Εκπτώσεις" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminDiscountsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const showCoupons = sp.tab === "coupons";
  const [discounts, coupons] = await Promise.all([listDiscounts(), listCustomerCoupons()]);
  const tabs = [
    { label: "Κωδικοί καταστήματος", count: discounts.length, href: "/admin/discounts", current: !showCoupons },
    { label: "Κουπόνια πελατών", count: coupons.length, href: "/admin/discounts?tab=coupons", current: showCoupons },
  ];

  return (
    <>
      <PageHeader
        title="Εκπτώσεις"
        description={
          showCoupons
            ? "Τα προσωπικά κουπόνια που δίνει αυτόματα το κατάστημα, και ποια παραγγελία χρησιμοποίησε το καθένα."
            : "Κωδικοί που οι πελάτες εισάγουν στο καλάθι τους."
        }
      />
      <nav aria-label="Είδος κωδικών" className="mb-6 flex gap-6 border-b border-border">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.current ? "page" : undefined}
            className={`-mb-px border-b-2 pb-2.5 text-sm font-medium ${
              t.current ? "border-ink text-ink" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {t.label} <span className="tabular-nums text-ink-muted">({t.count})</span>
          </Link>
        ))}
      </nav>
      {showCoupons ? (
        <CustomerCoupons coupons={coupons} filter={typeof sp.state === "string" ? sp.state : "all"} />
      ) : (
        <DiscountManager discounts={discounts} />
      )}
    </>
  );
}
