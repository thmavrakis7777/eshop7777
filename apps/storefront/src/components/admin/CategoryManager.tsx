"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  deleteCategoryAction,
  moveCategoryAction,
  saveCategoryAction,
} from "@/lib/admin/taxonomy-actions";
import type { AdminCategory } from "@/lib/admin/taxonomy";
import { MAX_CATEGORY_DEPTH } from "@/lib/category-depth";
import { FAQ_SLOTS } from "@/lib/faq-slots";
import { ImageUploadField } from "@/components/admin/ImageUploadField";
import { IMAGE_SIZE_HINTS } from "@/lib/admin/image-size-hints";

/**
 * The category tree, edited in place.
 *
 * Indentation shows nesting; reordering is up/down within a level rather than
 * drag-and-drop, which is fiddly on a touch device and needs a whole
 * interaction layer to be accessible. Two buttons work everywhere.
 */

const field =
  "w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-ink";

function slugFromName(name: string): string {
  const map: Record<string, string> = {
    α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i",
    κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s",
    ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
  };
  return name
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .split("").map((c) => map[c] ?? c).join("")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export function CategoryManager({
  categories,
  hiddenFromSearchIds = [],
}: {
  categories: AdminCategory[];
  /**
   * Categories the storefront currently keeps out of Google (no active
   * product in them or below — lib/category-visibility.ts). Shown as a label
   * so the owner sees which pages are hidden and why; it lifts by itself
   * once a product is added, nothing to switch back here.
   */
  hiddenFromSearchIds?: string[];
}) {
  const hiddenFromSearch = new Set(hiddenFromSearchIds);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AdminCategory | null>(null);
  const [search, setSearch] = useState("");

  // Typed search: a category matches by name or slug, accents and case
  // ignored («καμινετα» finds «Καμινέτα»). Its parents stay listed (dimmed)
  // so a match is never shown out of its place in the tree. The ↑/↓ checks
  // below still look at the full list, so ordering works mid-search too.
  const query = normalizeForSearch(search.trim());
  const visibleIds = query ? matchingWithAncestors(categories, query) : null;
  const matchCount = query ? categories.filter((c) => categoryMatches(c, query)).length : 0;

  function run(fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) {
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        if (result.message) setMsg({ ok: true, text: result.message });
        setEditing(null);
        setConfirmDelete(null);
        router.refresh();
      } else {
        setMsg({ ok: false, text: result.error ?? "Κάτι πήγε στραβά." });
      }
    });
  }

  return (
    <>
      {msg && (
        <div
          role="status"
          className={`mb-4 rounded-md border px-4 py-2.5 text-sm ${
            msg.ok ? "border-success/30 bg-success/5 text-success" : "border-danger/30 bg-danger/5 text-danger"
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Αναζήτηση κατηγορίας ή υποκατηγορίας…"
          aria-label="Αναζήτηση κατηγορίας"
          className="min-w-0 flex-1 basis-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-ink sm:basis-auto"
        />
        {query && (
          <span className="text-sm text-ink-muted" role="status">
            {matchCount === 0 ? "Καμία κατηγορία" : `${matchCount} ${matchCount === 1 ? "κατηγορία" : "κατηγορίες"}`}
          </span>
        )}
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="rounded-md bg-ink px-3.5 py-2 text-sm font-medium text-bg hover:bg-ink/90"
        >
          Νέα κατηγορία
        </button>
      </div>

      {editing === "new" && (
        <CategoryForm
          categories={categories}
          pending={pending}
          onCancel={() => setEditing(null)}
          onSave={(data) => run(() => saveCategoryAction(data))}
        />
      )}

      <div className="overflow-hidden rounded-lg border border-border">
        {categories.map((c, index) => {
          // Siblings stopped being adjacent rows once categories nest three
          // deep: the flat list puts a subcategory's whole subtree between it
          // and its next sibling, so checking only the neighbouring row
          // disabled both arrows on every parent that had children. Look for
          // a sibling anywhere before/after instead — which is also exactly
          // what the tree glyph below needs to know.
          const canUp = categories.slice(0, index).some((o) => o.parentId === c.parentId);
          const canDown = categories.slice(index + 1).some((o) => o.parentId === c.parentId);
          if (visibleIds && !visibleIds.has(c.id)) return null;
          // A parent kept only to show where a match sits.
          const contextOnly = Boolean(query) && !categoryMatches(c, query);

          return (
            <div key={c.id} className="border-b border-border last:border-b-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 transition-colors hover:bg-surface">
                {/* Half the indent on phones, where 1.5rem a level ate the row. */}
                <div
                  className={`min-w-0 flex-1 pl-[calc(var(--depth)*0.75rem)] md:pl-[calc(var(--depth)*1.5rem)] ${contextOnly ? "opacity-50" : ""}`}
                  style={{ "--depth": c.depth } as React.CSSProperties}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {/* ├ while more siblings follow, └ on the last one — the
                        same shape a file tree uses, so parent/child/grandchild
                        reads at a glance instead of from indentation alone. */}
                    {c.depth > 0 && (
                      <span aria-hidden="true" className="font-mono text-sm text-ink-muted">
                        {canDown ? "├──" : "└──"}
                      </span>
                    )}
                    <span className={c.depth === 0 ? "font-medium text-ink" : "text-ink"}>{c.name}</span>
                    {!c.isActive && (
                      <span className="rounded-sm bg-surface px-1.5 py-0.5 text-xs text-ink-muted">Ανενεργή</span>
                    )}
                    {hiddenFromSearch.has(c.id) && (
                      <span
                        className="rounded-sm bg-surface px-1.5 py-0.5 text-xs text-ink-muted"
                        title="Δεν έχει ενεργά προϊόντα, οπότε η Google δεν την εμφανίζει στα αποτελέσματα. Εμφανίζεται ξανά αυτόματα μόλις προστεθεί το πρώτο προϊόν. Οι επισκέπτες τη βλέπουν κανονικά."
                      >
                        Κρυφή από Google (χωρίς προϊόντα)
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-ink-muted">/{c.slug}</div>
                </div>

                <span className="text-sm tabular-nums text-ink-muted">
                  {c.productCount} {c.productCount === 1 ? "προϊόν" : "προϊόντα"}
                </span>

                <div className="flex flex-wrap items-center gap-1">
                  <IconButton
                    label="Μετακίνηση πάνω"
                    disabled={!canUp || pending}
                    onClick={() => run(() => moveCategoryAction(c.id, "up"))}
                  >
                    ↑
                  </IconButton>
                  <IconButton
                    label="Μετακίνηση κάτω"
                    disabled={!canDown || pending}
                    onClick={() => run(() => moveCategoryAction(c.id, "down"))}
                  >
                    ↓
                  </IconButton>
                  {/* Landing categories show curated content, not a product
                      grid, so there's no product order to set. */}
                  {c.pageType === "products" && (
                    <Link
                      href={`/admin/categories/${c.id}/products-order`}
                      className="inline-flex items-center rounded-md border border-border px-2.5 py-1 text-sm whitespace-nowrap hover:bg-surface max-md:min-h-10"
                    >
                      Σειρά προϊόντων
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditing(c.id)}
                    className="rounded-md border border-border px-2.5 py-1 text-sm hover:bg-surface"
                  >
                    Επεξεργασία
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(c)}
                    disabled={pending}
                    className="rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-danger/5 hover:text-danger"
                  >
                    Διαγραφή
                  </button>
                </div>
              </div>

              {editing === c.id && (
                <div className="border-t border-border bg-surface/40 px-4 py-4">
                  <CategoryForm
                    category={c}
                    categories={categories}
                    pending={pending}
                    onCancel={() => setEditing(null)}
                    onSave={(data) => run(() => saveCategoryAction(data))}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-5">
          <button
            type="button"
            aria-label="Άκυρο"
            onClick={() => setConfirmDelete(null)}
            className="absolute inset-0 bg-ink/30"
          />
          <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-lg border border-border bg-bg p-6">
            <h2 className="font-display text-lg text-ink">Διαγραφή κατηγορίας</h2>
            <p className="mt-2 text-sm text-ink-muted">
              Θα διαγραφεί η κατηγορία <strong className="text-ink">{confirmDelete.name}</strong>.
              {confirmDelete.childCount > 0 && " Έχει υποκατηγορίες — η διαγραφή θα απορριφθεί."}
              {confirmDelete.productCount > 0 &&
                ` Έχει ${confirmDelete.productCount} προϊόντα — η διαγραφή θα απορριφθεί.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-md border border-border px-3.5 py-2 text-sm font-medium hover:bg-surface"
              >
                Άκυρο
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => deleteCategoryAction(confirmDelete.id))}
                className="rounded-md bg-danger px-3.5 py-2 text-sm font-medium text-bg hover:bg-danger/90 disabled:opacity-50"
              >
                Διαγραφή
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function normalizeForSearch(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ");
}

function categoryMatches(c: AdminCategory, query: string): boolean {
  return normalizeForSearch(c.name).includes(query) || c.slug.toLowerCase().includes(query);
}

/** Matching categories plus every parent above them (by parentId). */
function matchingWithAncestors(categories: AdminCategory[], query: string): Set<string> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const ids = new Set<string>();
  for (const c of categories) {
    if (!categoryMatches(c, query)) continue;
    let cur: AdminCategory | undefined = c;
    while (cur && !ids.has(cur.id)) {
      ids.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return ids;
}

function IconButton({
  children,
  label,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-md border border-border px-2 py-1 text-sm text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function CategoryForm({
  category,
  categories,
  pending,
  onCancel,
  onSave,
}: {
  category?: AdminCategory;
  categories: AdminCategory[];
  pending: boolean;
  onCancel: () => void;
  onSave: (data: FormData) => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [slug, setSlug] = useState(category?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(category));
  const derivedSlug = slugTouched ? slug : slugFromName(name);
  const [pageType, setPageType] = useState<"products" | "landing">(category?.pageType ?? "products");
  const faq = category?.faq ?? [];
  const faqSlots = Math.max(FAQ_SLOTS, faq.length);
  // Drives whether the mega-menu promotion section shows at all — it only
  // ever applies to a top-level category (no parent), matching the mega
  // menu itself, which only ever opens for a category with a parentId of
  // null. Tracked live (not just category?.parentId) so picking a parent
  // for a brand-new category hides the section before the first save,
  // rather than only after a reload.
  const [parentId, setParentId] = useState(category?.parentId ?? "");
  const isMainCategory = parentId === "";
  const [megaMenuEnabled, setMegaMenuEnabled] = useState(category?.megaMenuEnabled ?? false);
  const [megaMenuDestinationType, setMegaMenuDestinationType] = useState<"all_products" | "sale">(
    category?.megaMenuDestinationType ?? "all_products"
  );
  // Unlike the mega-menu promo above, this applies at every depth — a
  // subcategory's own drill-down level shows this same link — so it is
  // never gated behind isMainCategory. Defaults match the DB's own
  // COALESCE defaults (enabled true, bottom) for a category that has never
  // had this row configured, so a brand-new category's form already shows
  // the real out-of-the-box behavior rather than an unrelated blank state.
  const [viewAllEnabled, setViewAllEnabled] = useState(category?.viewAllEnabled ?? true);
  const [viewAllPosition, setViewAllPosition] = useState<"top" | "bottom">(category?.viewAllPosition ?? "bottom");
  // Cross-listing (shop.category_secondary_parent) — the primary parent
  // above still determines this category's one canonical URL; these are
  // the EXTRA categories it also appears under. Tracked as a Set of ids so
  // toggling one checkbox doesn't re-scan the whole list.
  const [secondaryParentIds, setSecondaryParentIds] = useState<Set<string>>(
    () => new Set(category?.secondaryParents.map((p) => p.id) ?? [])
  );
  const [parentSearch, setParentSearch] = useState("");

  // A category cannot be its own parent, nor a descendant's child. The
  // server enforces this too; excluding them here just avoids offering a
  // choice that will be rejected.
  //
  // `subtreeHeight` is how many levels hang below this category, which is
  // what decides how shallow its new parent has to be: moving a branch
  // carries its children along, so a category with grandchildren of its own
  // can only ever become a top-level category.
  const descendantIds = new Set<string>();
  let subtreeHeight = 0;
  if (category) {
    descendantIds.add(category.id);
    let collecting = false;
    for (const c of categories) {
      if (c.id === category.id) { collecting = true; continue; }
      if (collecting) {
        if (c.depth > category.depth) {
          descendantIds.add(c.id);
          subtreeHeight = Math.max(subtreeHeight, c.depth - category.depth);
        } else break;
      }
    }
  }

  const parentOptions = categories.filter(
    (c) => !descendantIds.has(c.id) && c.depth + 1 + subtreeHeight <= MAX_CATEGORY_DEPTH
  );

  // A secondary parent can be any other category at any depth (the real
  // cases need an intermediate category, not just a top-level one) — only
  // self/descendants (would cycle) and the current primary parent (already
  // covers that relationship) are excluded. The server re-validates cycles
  // properly (including ones through other secondary edges this list can't
  // see), so this is a client-side convenience, not the real guarantee.
  const selectedSecondaryParents = categories.filter((c) => secondaryParentIds.has(c.id));
  const addableCandidates = categories.filter(
    (c) => !descendantIds.has(c.id) && c.id !== parentId && !secondaryParentIds.has(c.id)
  );
  const filteredAddableCandidates = parentSearch.trim()
    ? addableCandidates.filter((c) => c.name.toLowerCase().includes(parentSearch.trim().toLowerCase()))
    : addableCandidates;

  function addSecondaryParent(id: string) {
    setSecondaryParentIds((prev) => new Set(prev).add(id));
    setParentSearch("");
  }
  function removeSecondaryParent(id: string) {
    setSecondaryParentIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        data.set("slug", derivedSlug);
        if (category) data.set("id", category.id);
        onSave(data);
      }}
      className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-ink">Όνομα</label>
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus className={field} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-ink">Slug (URL)</label>
          <input
            value={derivedSlug}
            onChange={(e) => { setSlugTouched(true); setSlug(e.target.value); }}
            required
            className={field}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-ink">Γονική κατηγορία</label>
          <select name="parentId" value={parentId} onChange={(e) => setParentId(e.target.value)} className={field}>
            <option value="">— Καμία (κύρια κατηγορία) —</option>
            {parentOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {/* Non-breaking spaces: a <select> collapses ordinary
                    leading whitespace, so this is the only indentation an
                    option can actually keep. */}
                {"   ".repeat(c.depth)}
                {c.depth > 0 ? "└ " : ""}
                {c.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-ink-muted">
            Μέχρι τρία επίπεδα: κύρια κατηγορία → υποκατηγορία → υπο-υποκατηγορία.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-ink">Σειρά</label>
          <input
            name="sortOrder"
            defaultValue={category?.sortOrder ?? 0}
            inputMode="numeric"
            className={field}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-ink">Περιγραφή</label>
        <textarea name="description" rows={2} defaultValue={category?.description ?? ""} className={field} />
        <p className="text-xs text-ink-muted">
          Εμφανίζεται κάτω από τον τίτλο στη σελίδα της κατηγορίας. Άφησέ το κενό αν δεν έχεις κάτι
          ουσιαστικό να πεις — καλύτερα τίποτα παρά γενικόλογο κείμενο.
        </p>
      </div>

      {/* Every category, not just a landing page: the image is what the
          "Αγόρασε ανά κατηγορία" cards on the storefront show, so the owner
          needs it on an ordinary product category above all. */}
      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-ink">Εικόνα (προαιρετικό)</label>
        <ImageUploadField
          name="imagePath"
          defaultValue={category?.imagePath}
          slot="category"
          hint={IMAGE_SIZE_HINTS.category.image}
        />
        <p className="text-xs text-ink-muted">
          Ανέβασε αρχείο ή επικόλλησε URL. Χρησιμοποιείται στις κάρτες επιλογής κατηγορίας. Κενό = εμφανίζεται
          το αρχικό γράμμα της κατηγορίας.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-ink">Τύπος σελίδας</label>
        <select
          name="pageType"
          value={pageType}
          onChange={(e) => setPageType(e.target.value as "products" | "landing")}
          className={field}
        >
          <option value="products">Λίστα προϊόντων</option>
          <option value="landing">Σελίδα υπηρεσίας (κείμενο, FAQ — χωρίς λίστα προϊόντων)</option>
        </select>
        <p className="text-xs text-ink-muted">
          Χρησιμοποίησε «Σελίδα υπηρεσίας» για μια κατηγορία που δεν πουλάει προϊόντα απευθείας (π.χ. μια
          τοπική υπηρεσία) — η Περιγραφή γίνεται το εισαγωγικό κείμενο της σελίδας.
        </p>
      </div>

      {/* Both page types: a service page shows the FAQ under its intro, a
          product category after its products (CATEGORY_FAQ_SPEC.md). The
          server already saved whatever was sent for either type. */}
      <div className="flex flex-col gap-3 rounded-md border border-border p-4">
        <div>
          <p className="text-sm font-medium text-ink">Συχνές Ερωτήσεις (FAQ)</p>
          <p className="text-xs text-ink-muted">
            Μέχρι {faqSlots} ερωτήσεις. Άφησε μια ερώτηση ή απάντηση κενή για να μην εμφανιστεί εκείνο το ζευγάρι.
            {pageType === "products" && " Σε λίστα προϊόντων εμφανίζονται κάτω από τα προϊόντα, μόνο στην πρώτη σελίδα."}
          </p>
        </div>
        {Array.from({ length: faqSlots }, (_, k) => k + 1).map((i) => (
          <div key={i} className="flex flex-col gap-1.5 border-t border-border pt-3 first:border-t-0 first:pt-0">
            <label className="text-xs font-medium text-ink-muted">Ερώτηση {i}</label>
            <input name={`faqQuestion${i}`} defaultValue={faq[i - 1]?.question ?? ""} className={field} />
            <label className="text-xs font-medium text-ink-muted">Απάντηση {i}</label>
            <textarea name={`faqAnswer${i}`} rows={2} defaultValue={faq[i - 1]?.answer ?? ""} className={field} />
          </div>
        ))}
      </div>

      {/* Main categories only (section 11 of the spec) — this is the panel
          the desktop mega menu shows beside a category's subcategories, and
          the mega menu itself never opens for anything but a top-level
          category. Server-side, saveCategoryAction re-derives the same
          "no parent" condition from parentId rather than trusting this
          client-side gate. */}
      {isMainCategory && (
        <div className="flex flex-col gap-4 rounded-md border border-border p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-ink">Προβολή στο mega menu</p>
              <p className="text-xs text-ink-muted">
                Η δεξιά προωθητική στήλη που εμφανίζεται όταν κάποιος ανοίγει αυτή την κατηγορία στην κύρια
                πλοήγηση (desktop) — και μια πιο συμπαγής εκδοχή στο κινητό μενού.
              </p>
            </div>
            <label className="flex shrink-0 items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                name="megaMenuEnabled"
                checked={megaMenuEnabled}
                onChange={(e) => setMegaMenuEnabled(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
              Ενεργό
            </label>
          </div>

          {megaMenuEnabled && (
            <div className="flex flex-col gap-4 border-t border-border pt-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-ink">Εικόνα προβολής</label>
                <ImageUploadField
                  name="megaMenuImagePath"
                  hint={IMAGE_SIZE_HINTS.category.megaMenu}
                  defaultValue={category?.megaMenuImagePath}
                  slot="mega-menu"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-ink">Τίτλος</label>
                <input
                  name="megaMenuTitle"
                  defaultValue={category?.megaMenuTitle ?? ""}
                  placeholder="π.χ. Ανακάλυψε τα νέα είδη κουζίνας"
                  className={field}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-ink">Περιγραφή (προαιρετικό)</label>
                <textarea
                  name="megaMenuDescription"
                  rows={2}
                  defaultValue={category?.megaMenuDescription ?? ""}
                  className={field}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-ink">Κείμενο κουμπιού</label>
                <input
                  name="megaMenuButtonText"
                  defaultValue={category?.megaMenuButtonText ?? ""}
                  placeholder="π.χ. ΔΕΣ ΤΑ ΠΡΟΪΟΝΤΑ"
                  className={field}
                />
              </div>

              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium text-ink">Προορισμός κουμπιού</legend>
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="radio"
                    name="megaMenuDestinationType"
                    value="all_products"
                    checked={megaMenuDestinationType === "all_products"}
                    onChange={() => setMegaMenuDestinationType("all_products")}
                    className="h-4 w-4 accent-ink"
                  />
                  Όλα τα προϊόντα αυτής της κατηγορίας
                </label>
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="radio"
                    name="megaMenuDestinationType"
                    value="sale"
                    checked={megaMenuDestinationType === "sale"}
                    onChange={() => setMegaMenuDestinationType("sale")}
                    className="h-4 w-4 accent-ink"
                  />
                  Προϊόντα σε προσφορά αυτής της κατηγορίας
                </label>
                <p className="text-xs text-ink-muted">
                  Η δεύτερη επιλογή δείχνει πάντα τα πραγματικά προϊόντα σε έκπτωση αυτή τη στιγμή — τίποτα
                  να ενημερώνεις χειροκίνητα όταν αλλάζουν οι προσφορές.
                </p>
              </fieldset>
            </div>
          )}
        </div>
      )}

      {/* Every category, any depth — not gated like the mega-menu promo
          above. This is the drill-down link inside the mobile menu ("Δείτε
          όλα τα προϊόντα της κατηγορίας"), and every category with
          subcategories shows one at its own level, main category or not. */}
      <div className="flex flex-col gap-4 rounded-md border border-border p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink">Κινητό μενού — κουμπί «Δείτε όλα»</p>
            <p className="text-xs text-ink-muted">
              Ο σύνδεσμος που εμφανίζεται στο μενού πλοήγησης του κινητού, μαζί με τις υποκατηγορίες αυτής
              της κατηγορίας, και οδηγεί στη σελίδα με όλα τα προϊόντα της.
            </p>
          </div>
          <label className="flex shrink-0 items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              name="viewAllEnabled"
              checked={viewAllEnabled}
              onChange={(e) => setViewAllEnabled(e.target.checked)}
              className="h-4 w-4 accent-ink"
            />
            Ενεργό
          </label>
        </div>

        {viewAllEnabled && (
          <div className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:gap-6">
            <div className="flex flex-1 flex-col gap-1.5">
              <label className="text-sm font-medium text-ink">Κείμενο κουμπιού</label>
              <input
                name="viewAllButtonText"
                defaultValue={category?.viewAllButtonText ?? ""}
                // Must match DEFAULT_VIEW_ALL_TEXT in lib/data/categories.ts
                // — shown as a placeholder (the real fallback), not typed
                // into the field, so an admin who never touches this still
                // gets it without a duplicate value stored in the row.
                placeholder="Δείτε Όλα τα Προϊόντα της Κατηγορίας"
                className={field}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-ink">Θέση</label>
              <select
                name="viewAllPosition"
                value={viewAllPosition}
                onChange={(e) => setViewAllPosition(e.target.value as "top" | "bottom")}
                className={field}
              >
                <option value="bottom">Κάτω — μετά τις υποκατηγορίες</option>
                <option value="top">Πάνω — πριν τις υποκατηγορίες</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* True many-to-many cross-listing (shop.category_secondary_parent).
          Γονική κατηγορία above stays this category's ONE primary parent —
          the source of its canonical URL/breadcrumb, unaffected by this
          section — these are the EXTRA categories it also appears under in
          navigation and product listings. Submitted as hidden inputs (not
          the checkboxes below, which only exist to add new ones and would
          otherwise vanish from the form whenever the search text hides
          them) so the full selected set survives regardless of what the
          search box currently shows. */}
      <div className="flex flex-col gap-3 rounded-md border border-border p-4">
        <div>
          <p className="text-sm font-medium text-ink">Επιπλέον γονικές κατηγορίες</p>
          <p className="text-xs text-ink-muted">
            Η κατηγορία παραμένει μία — εμφανίζεται επιπλέον κάτω από κάθε κατηγορία που επιλέξεις εδώ, στην
            πλοήγηση και στη λίστα προϊόντων της, χωρίς να αλλάζει η κύρια διεύθυνσή της (URL) ή το breadcrumb.
          </p>
        </div>

        {selectedSecondaryParents.map((p) => (
          <input key={p.id} type="hidden" name="secondaryParentIds" value={p.id} />
        ))}

        {selectedSecondaryParents.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {selectedSecondaryParents.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-sm text-ink"
              >
                {p.name}
                <button
                  type="button"
                  onClick={() => removeSecondaryParent(p.id)}
                  aria-label={`Αφαίρεση ${p.name} από τις επιπλέον γονικές κατηγορίες`}
                  className="text-ink-muted hover:text-danger"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-ink" htmlFor="secondaryParentSearch">
            Προσθήκη γονικής κατηγορίας
          </label>
          <input
            id="secondaryParentSearch"
            type="text"
            value={parentSearch}
            onChange={(e) => setParentSearch(e.target.value)}
            placeholder="Αναζήτηση κατηγορίας…"
            className={field}
          />
          {parentSearch.trim() && (
            <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-border">
              {filteredAddableCandidates.length === 0 ? (
                <li className="px-3 py-2 text-sm text-ink-muted">Καμία κατηγορία δεν ταιριάζει.</li>
              ) : (
                filteredAddableCandidates.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => addSecondaryParent(c.id)}
                      className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-surface"
                    >
                      {"   ".repeat(c.depth)}
                      {c.depth > 0 ? "└ " : ""}
                      {c.name}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" name="isActive" defaultChecked={category?.isActive ?? true} className="h-4 w-4 accent-ink" />
        Ενεργή στο κατάστημα
      </label>

      {/* 0045 — e.g. gas cartridges. Checkout then offers only pickup and
          the Heraklion delivery for any cart holding one of its products. */}
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" name="noCourier" defaultChecked={category?.noCourier ?? false} className="mt-0.5 h-4 w-4 accent-ink" />
        <span>
          Χωρίς αποστολή με courier
          <span className="block text-xs text-ink-muted">
            Τα προϊόντα της κατηγορίας διατίθενται μόνο με παραλαβή από το κατάστημα ή παράδοση εντός Ηρακλείου.
          </span>
        </span>
      </label>

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-bg hover:bg-ink/90 disabled:opacity-50"
        >
          {pending ? "Αποθήκευση…" : "Αποθήκευση"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md border border-border px-4 py-2 text-sm hover:bg-surface">
          Άκυρο
        </button>
      </div>
    </form>
  );
}
