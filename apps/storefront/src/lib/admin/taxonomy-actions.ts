"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { requireAdmin, auditLog } from "@/lib/admin/auth";
import {
  TaxonomyError,
  deleteCategory,
  deleteCollection,
  listStockMovements,
  moveCategory,
  resetBestSellerOrder,
  resetCategoryProductOrder,
  saveBestSellerOrder,
  saveCategory,
  saveCategoryProductOrder,
  saveCategoryMegaMenuPromo,
  saveCategorySecondaryParents,
  saveCategoryViewAllButton,
  saveCollection,
  type StockMovement,
} from "@/lib/admin/taxonomy";
import { CatalogError, adjustStock, changeStockBy } from "@/lib/admin/products";
import { CATEGORY_CACHE_TAG } from "@/lib/data/categories";
import { CACHE_TAGS } from "@/lib/db/content";
import { META_FEED_CACHE_TAG } from "@/lib/db/meta-feed";
import type { ActionResult } from "@/lib/admin/catalog-actions";
import type { FaqItem } from "@/lib/types";
import { scheduleRestockNotifications } from "@/lib/stock-notifications";

function mapError(err: unknown): string {
  if (err instanceof TaxonomyError) {
    switch (err.code) {
      case "duplicate_slug": return "Υπάρχει ήδη εγγραφή με αυτό το slug.";
      case "has_children": return "Η κατηγορία έχει υποκατηγορίες. Διάγραψε ή μετακίνησέ τις πρώτα.";
      case "has_products": return "Η κατηγορία έχει προϊόντα. Μετακίνησέ τα σε άλλη κατηγορία πρώτα.";
      case "cycle": return "Μια κατηγορία δεν μπορεί να μπει μέσα στον εαυτό της.";
      case "too_deep":
        return "Οι κατηγορίες φτάνουν μέχρι τρία επίπεδα (κύρια → υποκατηγορία → υπο-υποκατηγορία).";
      case "not_found": return "Δεν βρέθηκε.";
    }
  }
  // The stock actions below throw CatalogError (lib/admin/products.ts), not
  // TaxonomyError — a variant deleted in another tab lands here.
  if (err instanceof CatalogError && err.code === "not_found") return "Δεν βρέθηκε.";
  return "Κάτι πήγε στραβά. Δοκίμασε ξανά.";
}

const slugField = z
  .string()
  .trim()
  .min(1, "Το slug είναι υποχρεωτικό.")
  .regex(/^[a-z0-9-]+$/, "Το slug επιτρέπει μόνο πεζά λατινικά, αριθμούς και παύλες.");

const text = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s.length > 0 ? s : null;
};

/**
 * Category and collection changes ripple into the storefront's navigation,
 * which every page renders — so these revalidate the root layout, not just
 * the admin route.
 */
function revalidateStorefront() {
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------------------

const categorySchema = z.object({
  name: z.string().trim().min(1, "Το όνομα είναι υποχρεωτικό."),
  slug: slugField,
});

// Flat numbered Q/A slots rather than a dynamic list editor — a flat set of
// fields matches how every other admin form on this site is built (see
// CmsForm). Reads every slot the form sent (FAQ_SLOTS, or more when the
// category already had more), so a save never drops an existing pair.
// Blank pairs are dropped rather than stored as empty strings, so the
// storefront's "only render what's actually there" checks stay simple.
function parseFaq(formData: FormData): FaqItem[] | null {
  const items: FaqItem[] = [];
  for (let i = 1; formData.has(`faqQuestion${i}`); i++) {
    const question = text(formData.get(`faqQuestion${i}`));
    const answer = text(formData.get(`faqAnswer${i}`));
    if (question && answer) items.push({ question, answer });
  }
  return items.length > 0 ? items : null;
}

export async function saveCategoryAction(formData: FormData): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const parsed = categorySchema.safeParse({ name: formData.get("name"), slug: formData.get("slug") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const pageTypeRaw = formData.get("pageType");
  const pageType = pageTypeRaw === "landing" ? "landing" : "products";

  const id = text(formData.get("id")) ?? undefined;
  const parentId = text(formData.get("parentId"));
  try {
    const savedId = await saveCategory({
      id,
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: text(formData.get("description")),
      parentId,
      sortOrder: Number(formData.get("sortOrder") ?? 0) || 0,
      isActive: formData.get("isActive") === "on",
      pageType,
      imagePath: text(formData.get("imagePath")),
      faq: parseFaq(formData),
      noCourier: formData.get("noCourier") === "on",
    });

    // Mega-menu promo is main-category-only (section 11 of the spec) — the
    // form only ever shows/submits these fields for a top-level category,
    // but the server re-derives "is this top-level" from parentId itself
    // rather than trusting a client-side decision, so a manipulated request
    // can't attach a promo panel to a subcategory the mega menu never reads.
    if (!parentId) {
      const destinationTypeRaw = formData.get("megaMenuDestinationType");
      await saveCategoryMegaMenuPromo(savedId, {
        enabled: formData.get("megaMenuEnabled") === "on",
        imagePath: text(formData.get("megaMenuImagePath")),
        title: text(formData.get("megaMenuTitle")),
        description: text(formData.get("megaMenuDescription")),
        buttonText: text(formData.get("megaMenuButtonText")),
        destinationType: destinationTypeRaw === "sale" ? "sale" : "all_products",
      });
    }

    // Unlike the mega-menu promo, the mobile "view all" link applies at
    // every depth (any category with children shows one in the drill-down),
    // so this is saved unconditionally — no parentId gate.
    const viewAllPositionRaw = formData.get("viewAllPosition");
    await saveCategoryViewAllButton(savedId, {
      enabled: formData.get("viewAllEnabled") === "on",
      buttonText: text(formData.get("viewAllButtonText")),
      position: viewAllPositionRaw === "top" ? "top" : "bottom",
    });

    // Cross-listing (secondary parents) — a plain multi-value checkbox list,
    // so getAll() is the complete desired set the admin just submitted.
    // saveCategorySecondaryParents does its own cycle/self-reference
    // validation server-side rather than trusting the checked ids came from
    // the real form (the client already excludes self/descendants, but a
    // crafted request bypassing that must still be rejected here).
    await saveCategorySecondaryParents(savedId, formData.getAll("secondaryParentIds") as string[]);

    await auditLog(admin.id, id ? "category.update" : "category.create", "category", savedId, {
      name: parsed.data.name,
    });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }

  revalidatePath("/admin/categories");
  revalidateStorefront();
  updateTag(CATEGORY_CACHE_TAG);
  return { ok: true, message: id ? "Η κατηγορία ενημερώθηκε." : "Η κατηγορία δημιουργήθηκε." };
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  try {
    await deleteCategory(id);
    await auditLog(admin.id, "category.delete", "category", id);
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath("/admin/categories");
  // deleteCategory() also removes the category's shop.seo_meta row (if any)
  // in the same transaction — this just makes sure the SEO Management page
  // stops showing it as customised immediately, not after its own revalidate.
  revalidatePath("/admin/content/seo");
  updateTag(CACHE_TAGS.seo);
  revalidateStorefront();
  updateTag(CATEGORY_CACHE_TAG);
  return { ok: true, message: "Η κατηγορία διαγράφηκε." };
}

export async function moveCategoryAction(id: string, direction: "up" | "down"): Promise<ActionResult> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  try {
    await moveCategory(id, direction);
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath("/admin/categories");
  revalidateStorefront();
  updateTag(CATEGORY_CACHE_TAG);
  return { ok: true };
}

// A category page lists at most a few hundred products; the cap only stops a
// direct call (every Server Action is a public endpoint) from sending an
// unbounded array.
const productOrderSchema = z.object({
  categoryId: z.guid(),
  productIds: z.array(z.guid()).max(2000),
});

export async function saveCategoryProductOrderAction(
  categoryId: string,
  productIds: string[]
): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  const parsed = productOrderSchema.safeParse({ categoryId, productIds });
  if (!parsed.success) return { ok: false, error: "Κάτι πήγε στραβά. Δοκίμασε ξανά." };
  try {
    await saveCategoryProductOrder(parsed.data.categoryId, [...new Set(parsed.data.productIds)]);
    await auditLog(admin.id, "category.product_order", "category", parsed.data.categoryId, {
      productCount: parsed.data.productIds.length,
    });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath(`/admin/categories/${parsed.data.categoryId}/products-order`);
  revalidatePath("/admin/categories");
  revalidateStorefront();
  return { ok: true, message: "Η σειρά αποθηκεύτηκε." };
}

export async function saveBestSellerOrderAction(productIds: string[]): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  const parsed = z.array(z.guid()).max(2000).safeParse(productIds);
  if (!parsed.success) return { ok: false, error: "Κάτι πήγε στραβά. Δοκίμασε ξανά." };
  try {
    await saveBestSellerOrder([...new Set(parsed.data)]);
    await auditLog(admin.id, "best_sellers.order", "product", undefined, { productCount: parsed.data.length });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath("/admin/best-sellers");
  revalidateStorefront();
  return { ok: true, message: "Η σειρά αποθηκεύτηκε." };
}

export async function resetBestSellerOrderAction(): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  try {
    await resetBestSellerOrder();
    await auditLog(admin.id, "best_sellers.order_reset", "product");
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath("/admin/best-sellers");
  revalidateStorefront();
  return { ok: true, message: "Επανήλθε η αυτόματη σειρά." };
}

export async function resetCategoryProductOrderAction(categoryId: string): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  if (!z.guid().safeParse(categoryId).success) return { ok: false, error: "Δεν βρέθηκε." };
  try {
    await resetCategoryProductOrder(categoryId);
    await auditLog(admin.id, "category.product_order_reset", "category", categoryId);
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath(`/admin/categories/${categoryId}/products-order`);
  revalidatePath("/admin/categories");
  revalidateStorefront();
  return { ok: true, message: "Επανήλθε η αυτόματη σειρά." };
}

// ---------------------------------------------------------------------------

const collectionSchema = z.object({
  title: z.string().trim().min(1, "Ο τίτλος είναι υποχρεωτικός."),
  slug: slugField,
});

export async function saveCollectionAction(formData: FormData): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const parsed = collectionSchema.safeParse({ title: formData.get("title"), slug: formData.get("slug") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const id = text(formData.get("id")) ?? undefined;
  try {
    const savedId = await saveCollection({
      id,
      title: parsed.data.title,
      slug: parsed.data.slug,
      description: text(formData.get("description")),
      sortOrder: Number(formData.get("sortOrder") ?? 0) || 0,
      isActive: formData.get("isActive") === "on",
    });
    await auditLog(admin.id, id ? "collection.update" : "collection.create", "collection", savedId, {
      title: parsed.data.title,
    });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }

  revalidatePath("/admin/collections");
  revalidateStorefront();
  return { ok: true, message: id ? "Η συλλογή ενημερώθηκε." : "Η συλλογή δημιουργήθηκε." };
}

export async function deleteCollectionAction(id: string): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  try {
    await deleteCollection(id);
    await auditLog(admin.id, "collection.delete", "collection", id);
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath("/admin/collections");
  revalidateStorefront();
  return { ok: true, message: "Η συλλογή διαγράφηκε." };
}

// ---------------------------------------------------------------------------

/**
 * Everything a stock change has to refresh, shared by both stock actions
 * below. Stock isn't in the search index, but it is the Meta feed's
 * availability field — setStockAction used to skip the feed, so Facebook/
 * Instagram could show a sold-out item as available for up to the feed's
 * 5-minute cache.
 */
function revalidateAfterStockChange() {
  revalidatePath("/admin/inventory");
  revalidatePath("/admin/products");
  revalidateStorefront();
  updateTag(META_FEED_CACHE_TAG);
  scheduleRestockNotifications();
}

/**
 * The inventory screen's "Ιστορικό" panel, loaded only when opened — the
 * screen lists up to 300 rows, and nobody reads the history of all of them.
 */
export async function getStockHistoryAction(
  variantId: string
): Promise<{ ok: true; movements: StockMovement[] } | { ok: false; error: string }> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  try {
    return { ok: true, movements: await listStockMovements(variantId) };
  } catch {
    return { ok: false, error: "Κάτι πήγε στραβά. Δοκίμασε ξανά." };
  }
}

/**
 * The inventory screen's −/+ buttons. The screen gathers quick clicks into
 * one call (five taps on + arrive as delta 5), so `delta` is any non-zero
 * whole number — the cap only rejects a garbage request.
 */
export async function changeStockByAction(
  variantId: string,
  delta: number
): Promise<{ ok: true; stock: number } | { ok: false; error: string }> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10_000) {
    return { ok: false, error: "Μη έγκυρη αλλαγή αποθέματος." };
  }
  let stock: number;
  try {
    stock = await changeStockBy(variantId, delta, admin.id);
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidateAfterStockChange();
  return { ok: true, stock };
}

export async function setStockAction(variantId: string, quantity: number, note?: string): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  if (!Number.isInteger(quantity) || quantity < 0) {
    return { ok: false, error: "Το απόθεμα πρέπει να είναι μη αρνητικός ακέραιος." };
  }
  try {
    // Goes through adjustStock so the change is recorded as an
    // inventory_movement with the admin who made it — stock never moves
    // without an audit row.
    await adjustStock(variantId, quantity, admin.id, "manual", note);
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidateAfterStockChange();
  return { ok: true, message: "Το απόθεμα ενημερώθηκε." };
}
