"use client";

import type { Product } from "@/lib/types";
import { SearchResultRow } from "@/components/layout/SearchResultRow";
import { PhoneIcon } from "@/components/ui/Icons";
import { telHref } from "@/components/layout/PhoneOrders";

/** The owner's best sellers as search rows — before typing, and when nothing matched. */
export function SuggestedProducts({ products, onNavigate }: { products: Product[]; onNavigate: () => void }) {
  if (products.length === 0) return null;
  return (
    <div>
      <p className="px-3 pb-1 pt-3 text-xs font-medium text-ink-muted sm:px-4">Best Sellers</p>
      <ul role="listbox" aria-label="Best Sellers" className="grid lg:grid-cols-2">
        {products.map((product) => (
          <SearchResultRow
            key={product.id}
            product={product}
            optionId={`search-suggestion-${product.id}`}
            active={false}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </div>
  );
}

/** «Δεν το βρήκατε; Καλέστε μας» — the shop carries more than the site lists. */
export function SearchCallUs({ phone }: { phone: string | null }) {
  if (!phone) return null;
  return (
    <a
      href={telHref(phone)}
      className="inline-flex items-center gap-2 py-1.5 text-sm font-medium text-accent hover:underline"
    >
      <PhoneIcon className="hidden h-4 w-4 shrink-0 sm:block" />
      <span>
        Δεν το βρήκατε; Καλέστε μας <span className="whitespace-nowrap tabular-nums">{phone}</span>
      </span>
    </a>
  );
}
