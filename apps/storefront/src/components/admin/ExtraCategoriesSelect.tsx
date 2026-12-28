"use client";

import { useState } from "react";
import type { CategoryOption } from "@/lib/admin/products";

/**
 * «Εμφάνιση και σε άλλες υποκατηγορίες» — the extra category pages a product
 * is listed on, besides its own category (shop.product_extra_category). Each
 * one is submitted as an `extraCategoryIds` value.
 */
export function ExtraCategoriesSelect({
  categories,
  defaultValue,
}: {
  categories: CategoryOption[];
  defaultValue: string[];
}) {
  const [selected, setSelected] = useState(defaultValue);
  const byId = new Map(categories.map((c) => [c.id, c]));

  // Full path: the same short name can exist under different categories.
  function pathOf(id: string): string {
    const names: string[] = [];
    let cur = byId.get(id);
    while (cur) {
      names.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return names.join(" › ");
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-ink-muted" htmlFor="extra-category">
        Εμφάνιση και σε άλλες υποκατηγορίες
      </label>
      {selected.length > 0 && (
        <ul className="mb-2 flex flex-col gap-1.5">
          {selected.map((id) => (
            <li
              key={id}
              className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5 text-sm text-ink"
            >
              <input type="hidden" name="extraCategoryIds" value={id} />
              <span>{pathOf(id)}</span>
              <button
                type="button"
                onClick={() => setSelected((s) => s.filter((x) => x !== id))}
                aria-label={`Αφαίρεση από ${pathOf(id)}`}
                className="shrink-0 text-xs text-ink-muted underline hover:text-ink"
              >
                Αφαίρεση
              </button>
            </li>
          ))}
        </ul>
      )}
      <select
        id="extra-category"
        value=""
        onChange={(e) => {
          const id = e.target.value;
          if (id) setSelected((s) => (s.includes(id) ? s : [...s, id]));
        }}
        className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-ink"
      >
        <option value="">— Προσθήκη υποκατηγορίας —</option>
        {categories
          .filter((c) => c.parentId && !selected.includes(c.id))
          .map((c) => (
            <option key={c.id} value={c.id}>
              {pathOf(c.id)}
            </option>
          ))}
      </select>
      <p className="mt-1 text-xs text-ink-muted">
        Το προϊόν φαίνεται και στις σελίδες αυτών των υποκατηγοριών, με την ίδια διεύθυνση.
      </p>
    </div>
  );
}
