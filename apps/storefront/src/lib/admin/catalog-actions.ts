"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { isValidEan, normalizeEan } from "@/lib/ean";
import { requireAdmin, auditLog } from "@/lib/admin/auth";
import {
  CatalogError,
  addProductImage,
  bulkAddToCollection,
  bulkAdjustPrice,
  bulkArchive,
  bulkSetActive,
  bulkSetCategory,
  bulkSetStock,
  createProduct,
  deleteProductById,
  deleteProductImage,
  deleteVariant,
  findProductByInternalCode,
  getProductPickerRows,
  getProductTitle,
  listProducts,
  otherProductsWithEan,
  quickRenameProduct,
  quickSetActive,
  quickSetPrice,
  quickSetStock,
  reorderProductImages,
  saveVariant,
  saveLengthRule,
  getLengthStepCm,
  slugify,
  updateProduct,
  updateProductImageAlt,
} from "@/lib/admin/products";
import { createMediaAsset } from "@/lib/admin/cms";
import { uploadOptimizedImage, UploadError } from "@/lib/storage/upload";
import { SEARCH_CACHE_TAG } from "@/lib/db/catalog";
import { META_FEED_CACHE_TAG } from "@/lib/db/meta-feed";
import { formatMetres, metresToSteps, stepPriceCents } from "@/lib/length";
import { scheduleRestockNotifications } from "@/lib/stock-notifications";

/**
 * Every action here calls requireAdmin() FIRST, before reading its arguments.
 * A Server Action is a public HTTP endpoint that middleware never sees, so
 * the session check cannot live anywhere else.
 */

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

export type ProductPickerHit = { slug: string; title: string; categoryName: string | null };

/**
 * Product search for admin pickers (currently the homepage rail's manual
 * product selection). Returns only what a picker row shows — never the full
 * admin product payload — so it stays a cheap keystroke-rate call.
 */
export async function searchProductsForPickerAction(
  query: string,
  opts: { bestSellersOnly?: boolean } = {}
): Promise<ProductPickerHit[]> {
  try {
    await requireAdmin();
  } catch {
    return [];
  }
  const { products } = await listProducts({
    q: query.trim() || undefined,
    bestSellersOnly: opts.bestSellersOnly,
    // The ticked best sellers are a short, owner-made list — show all of it
    // to scroll through, not just the first 10.
    perPage: opts.bestSellersOnly ? 60 : 10,
  });
  return products.map((p) => ({
    slug: p.slug,
    title: p.title,
    categoryName: p.categoryName,
  }));
}

/** Resolves stored slugs back to titles so a saved picker shows real names. */
export async function resolveProductTitlesAction(slugs: string[]): Promise<ProductPickerHit[]> {
  try {
    await requireAdmin();
  } catch {
    return [];
  }
  if (slugs.length === 0) return [];
  // By slug, not from the product list: that is capped at 100 rows, so an
  // older pick went missing here and was dropped on the next save.
  const bySlug = new Map((await getProductPickerRows(slugs)).map((p) => [p.slug, p]));
  // Preserve the caller's order — it's the display order the owner chose.
  return slugs.flatMap((slug) => {
    const p = bySlug.get(slug);
    return p ? [p] : [];
  });
}

function mapError(err: unknown): string {
  if (err instanceof CatalogError) {
    switch (err.code) {
      case "duplicate_slug": return "Υπάρχει ήδη προϊόν με αυτό το slug.";
      case "duplicate_sku": return "Υπάρχει ήδη προϊόν με αυτόν τον κωδικό (SKU).";
      case "duplicate_internal_code": return "Ο εσωτερικός κωδικός χρησιμοποιείται ήδη.";
      case "last_variant": return "Δεν μπορείς να διαγράψεις τη μοναδική παραλλαγή ενός προϊόντος.";
      case "not_found": return "Δεν βρέθηκε.";
      case "stale_images": return "Οι εικόνες άλλαξαν σε άλλη καρτέλα. Ανανέωσε τη σελίδα και δοκίμασε ξανά.";
      case "price_not_divisible":
        return "Μια τιμή του προϊόντος δεν μοιράζεται ακριβώς στο βήμα (π.χ. 2,99 € ανά μέτρο σε 0,5 μ). Άλλαξέ την πρώτα.";
      case "invalid_length_rule":
        return "Το ελάχιστο και το μέγιστο μήκος πρέπει να είναι πολλαπλάσια του βήματος, με ελάχιστο ≤ μέγιστο.";
      case "multiple_variants":
        return "Το προϊόν έχει παραλλαγές με δική τους τιμή και απόθεμα. Άλλαξέ τες μέσα στο προϊόν.";
      case "compare_at_not_above":
        return "Το προϊόν είναι σε προσφορά: η νέα τιμή πρέπει να μείνει κάτω από την αρχική. Άλλαξε την προσφορά μέσα στο προϊόν.";
      case "stale_stock":
        return "Το απόθεμα άλλαξε στο μεταξύ (π.χ. από μια πώληση). Η λίστα ανανεώθηκε, δοκίμασε ξανά.";
    }
  }
  if (err instanceof Error && err.message === "Not authenticated") {
    return "Η συνεδρία σου έληξε. Συνδέσου ξανά.";
  }
  return "Κάτι πήγε στραβά. Δοκίμασε ξανά.";
}

// Prices arrive as "24,90" or "24.90" — Greek keyboards produce a comma.
// Parsed to cents here so no rounding happens more than once.
const priceToCents = (value: FormDataEntryValue | null): number => {
  const raw = String(value ?? "").replace(/\s/g, "").replace(",", ".");
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

const optionalPriceToCents = (value: FormDataEntryValue | null): number | null => {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  return priceToCents(value);
};

const optionalText = (value: FormDataEntryValue | null): string | null => {
  const s = String(value ?? "").trim();
  return s.length > 0 ? s : null;
};

const optionalNumber = (value: FormDataEntryValue | null): number | null => {
  const s = String(value ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

const SHIPPING_CLASSES = ["standard", "heavy", "large", "custom"] as const;
type ShippingClass = (typeof SHIPPING_CLASSES)[number];

/** Anything not in the allowed set falls back to standard, never to a surcharge. */
const parseShippingClass = (value: FormDataEntryValue | null): ShippingClass => {
  const s = String(value ?? "standard");
  return (SHIPPING_CLASSES as readonly string[]).includes(s) ? (s as ShippingClass) : "standard";
};

/** Euros ("12", "12,50") to cents, or null when blank/unparseable. */
const optionalCents = optionalPriceToCents;

// Internal product code (e.g. "MH-00125") — admin-only, separate from SKU.
// Trimmed and uppercased like SKU, but never required: blank clears it.
const INTERNAL_CODE_RE = /^[A-Z0-9-]{1,40}$/;
function validateInternalCode(value: FormDataEntryValue | null): { code: string | null } | { error: string } {
  const raw = String(value ?? "").trim().toUpperCase();
  if (!raw) return { code: null };
  if (!INTERNAL_CODE_RE.test(raw)) {
    return { error: "Ο εσωτερικός κωδικός επιτρέπει μόνο κεφαλαία λατινικά, αριθμούς και παύλες." };
  }
  return { code: raw };
}

// Barcode (0046): optional, digits only once spaces/dashes are dropped, and
// the check digit must add up — a mistyped number is caught here, not later
// by a marketplace rejecting it.
function validateEan(value: FormDataEntryValue | null): { ean: string | null } | { error: string } {
  const raw = normalizeEan(String(value ?? ""));
  if (!raw) return { ean: null };
  if (!isValidEan(raw)) {
    return { error: "Ο κωδικός EAN δεν είναι έγκυρος. Γράψε όλα τα ψηφία κάτω από το barcode (συνήθως 13)." };
  }
  return { ean: raw };
}

// ---------------------------------------------------------------------------
// Product
// ---------------------------------------------------------------------------

const productSchema = z.object({
  title: z.string().trim().min(1, "Ο τίτλος είναι υποχρεωτικός."),
  slug: z.string().trim().min(1, "Το slug είναι υποχρεωτικό.")
    .regex(/^[a-z0-9-]+$/, "Το slug επιτρέπει μόνο πεζά λατινικά, αριθμούς και παύλες."),
});

export async function saveProductAction(productId: string, formData: FormData): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const parsed = productSchema.safeParse({
    title: formData.get("title"),
    slug: formData.get("slug"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const internalCodeResult = validateInternalCode(formData.get("internalCode"));
  if ("error" in internalCodeResult) return { ok: false, error: internalCodeResult.error };

  try {
    await updateProduct(productId, {
      title: parsed.data.title,
      slug: parsed.data.slug,
      description: optionalText(formData.get("description")),
      categoryId: optionalText(formData.get("categoryId")),
      isActive: formData.get("isActive") === "on",
      isNewOverride: formData.get("isNewOverride") === "on",
      isBestSeller: formData.get("isBestSeller") === "on",
      internalCode: internalCodeResult.code,
      brand: optionalText(formData.get("brand")),
      material: optionalText(formData.get("material")),
      weightGrams: optionalNumber(formData.get("weightGrams")),
      lengthCm: optionalNumber(formData.get("lengthCm")),
      widthCm: optionalNumber(formData.get("widthCm")),
      heightCm: optionalNumber(formData.get("heightCm")),
      diameterCm: optionalNumber(formData.get("diameterCm")),
      originCountry: optionalText(formData.get("originCountry")),
      // Shipping is money the customer gets charged, so neither field is
      // trusted: the class is checked against the allowed set, and the cost is
      // clamped non-negative. A class other than "standard" with no cost
      // entered stays NULL and simply ships at the standard rate — the label
      // never silently invents a surcharge.
      shippingClass: parseShippingClass(formData.get("shippingClass")),
      shippingCostCents: (() => {
        if (parseShippingClass(formData.get("shippingClass")) === "standard") return null;
        const cents = optionalCents(formData.get("shippingCost"));
        return cents == null ? null : Math.max(0, cents);
      })(),
      badgeLabel: optionalText(formData.get("badgeLabel")),
      badgeTone: (formData.get("badgeTone") as "accent" | "success" | "neutral") ?? "neutral",
      warrantyText: optionalText(formData.get("warrantyText")),
      downloadsUrl: optionalText(formData.get("downloadsUrl")),
      deliveryTextOverride: optionalText(formData.get("deliveryTextOverride")),
      returnsTextOverride: optionalText(formData.get("returnsTextOverride")),
      paymentTextOverride: optionalText(formData.get("paymentTextOverride")),
      hideFromSearch: formData.get("hideFromSearch") === "on",
      isSearchBoosted: formData.get("isSearchBoosted") === "on",
      collectionIds: formData.getAll("collectionIds").map(String).filter(Boolean),
      extraCategoryIds: formData.getAll("extraCategoryIds").map(String).filter(Boolean),
      seo: {
        seoTitle: optionalText(formData.get("seoTitle")),
        metaDescription: optionalText(formData.get("metaDescription")),
        ogTitle: optionalText(formData.get("ogTitle")),
        ogDescription: optionalText(formData.get("ogDescription")),
        keywords: optionalText(formData.get("keywords")),
        robots: formData.get("robots") === "noindex" ? "noindex" : "index",
      },
    });
    await auditLog(admin.id, "product.update", "product", productId, { title: parsed.data.title });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }

  // Both the admin view and the public product page must reflect the change.
  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath(`/proionta/${parsed.data.slug}`, "page");
  revalidatePath("/", "layout");
  // title/slug/hideFromSearch/isSearchBoosted all feed the search index.
  updateTag(SEARCH_CACHE_TAG);
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message: "Οι αλλαγές αποθηκεύτηκαν." };
}

const newProductSchema = z.object({
  title: z.string().trim().min(1, "Ο τίτλος είναι υποχρεωτικός."),
  sku: z.string().trim().min(1, "Ο κωδικός (SKU) είναι υποχρεωτικός."),
});

/**
 * Returns the new id rather than redirecting: the form still has the photos
 * picked alongside it to upload (they need the product to exist first), and
 * opens the editor itself afterwards.
 */
export async function createProductAction(
  formData: FormData
): Promise<{ ok: true; productId: string } | { ok: false; error: string }> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const parsed = newProductSchema.safeParse({
    title: formData.get("title"),
    sku: formData.get("sku"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const internalCodeResult = validateInternalCode(formData.get("internalCode"));
  if ("error" in internalCodeResult) return { ok: false, error: internalCodeResult.error };
  const eanResult = validateEan(formData.get("ean"));
  if ("error" in eanResult) return { ok: false, error: eanResult.error };

  // Same guard as the variant editor — "-3" or "2,5" used to reach the
  // database and come back as the generic "something went wrong".
  const stockQuantity = Number(formData.get("stock") ?? 0) || 0;
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    return { ok: false, error: "Το απόθεμα πρέπει να είναι μη αρνητικός ακέραιος." };
  }

  const slugInput = optionalText(formData.get("slug"));
  let id: string;
  try {
    id = await createProduct({
      title: parsed.data.title,
      slug: slugInput ?? slugify(parsed.data.title),
      sku: parsed.data.sku.toUpperCase(),
      priceCents: priceToCents(formData.get("price")),
      stockQuantity,
      categoryId: optionalText(formData.get("categoryId")),
      internalCode: internalCodeResult.code,
      ean: eanResult.ean,
      adminUserId: admin.id,
    });
    await auditLog(admin.id, "product.create", "product", id, { title: parsed.data.title });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }

  revalidatePath("/admin/products");
  updateTag(SEARCH_CACHE_TAG);
  updateTag(META_FEED_CACHE_TAG);
  // New products start inactive, so the form sends the operator on to the
  // editor to finish them rather than back to a list where nothing looks
  // different.
  return { ok: true, productId: id };
}

/**
 * Live "Code already in use" check as the admin types/blurs the internal
 * code field — read-only, cheap, never throws to the caller (an auth hiccup
 * here must not block typing; the real, authoritative check is the one
 * inside updateProduct/createProduct at save time).
 */
export async function checkInternalCodeAction(
  code: string,
  excludeProductId?: string
): Promise<{ available: true } | { available: false; productId: string; productTitle: string }> {
  try {
    await requireAdmin();
  } catch {
    return { available: true };
  }
  const raw = code.trim().toUpperCase();
  if (!raw) return { available: true };
  const hit = await findProductByInternalCode(raw, excludeProductId);
  return hit ? { available: false, productId: hit.id, productTitle: hit.title } : { available: true };
}

/**
 * Single-product delete — used by the "Delete Product" action inside the
 * duplicate-internal-code warning and by the product edit page's delete
 * panel (every other delete path is the bulk list action). Same
 * authorization and the same order-history guard as bulkArchive, just for
 * one id. `deleted` tells the caller which of the two outcomes happened, so
 * the edit page can leave a page that no longer exists but stay on one that
 * was only deactivated.
 */
export async function deleteProductAction(
  productId: string
): Promise<{ ok: true; message: string; deleted: boolean } | { ok: false; error: string }> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  try {
    const result = await deleteProductById(productId);
    await auditLog(admin.id, "product.delete", "product", productId, result);
    revalidatePath("/admin/products");
    revalidatePath("/", "layout");
    updateTag(SEARCH_CACHE_TAG);
    updateTag(META_FEED_CACHE_TAG);
    return {
      ok: true,
      deleted: result.deleted,
      message: result.deleted
        ? "Το προϊόν διαγράφηκε οριστικά."
        : "Το προϊόν έχει παραγγελίες, οπότε απενεργοποιήθηκε αντί να διαγραφεί.",
    };
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

export async function saveVariantAction(productId: string, formData: FormData): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const sku = String(formData.get("sku") ?? "").trim().toUpperCase();
  if (!sku) return { ok: false, error: "Ο κωδικός (SKU) είναι υποχρεωτικός." };

  const priceCents = priceToCents(formData.get("price"));
  const compareAt = optionalPriceToCents(formData.get("compareAtPrice"));
  // A "sale" price that isn't lower than the original is not a sale — reject
  // it rather than render a -0% badge on the storefront.
  if (compareAt != null && compareAt <= priceCents) {
    return { ok: false, error: "Η αρχική τιμή πρέπει να είναι μεγαλύτερη από την τιμή πώλησης." };
  }

  // Same guard setStockAction (taxonomy-actions.ts) already applies — this editor
  // was the one path that didn't, so a typo like "-3" saved straight through
  // (found in a full project audit; db/migrations/0026 adds the matching
  // CHECK constraint as defense in depth).
  //
  // Sold by length (LENGTH_SALES_SPEC.md): the form shows and sends metres
  // («37,5»), stored as steps; the price is per metre and must split into
  // whole-cent steps. Both are read against the product's step as saved
  // now, never a step the browser claims.
  const stepCm = await getLengthStepCm(productId);
  let stockQuantity: number;
  if (stepCm != null) {
    const steps = metresToSteps(String(formData.get("stock") ?? "0"), stepCm);
    if (steps == null || steps < 0) {
      return { ok: false, error: `Το απόθεμα σε μέτρα πρέπει να είναι πολλαπλάσιο του ${formatMetres(1, stepCm)}.` };
    }
    stockQuantity = steps;
    if (stepPriceCents(priceCents, stepCm) == null || (compareAt != null && stepPriceCents(compareAt, stepCm) == null)) {
      return {
        ok: false,
        error: `Η τιμή ανά μέτρο πρέπει να μοιράζεται ακριβώς σε κομμάτια των ${formatMetres(1, stepCm)} (π.χ. 3,00 € ή 3,10 €, όχι 2,99 €).`,
      };
    }
  } else {
    stockQuantity = Number(formData.get("stock") ?? 0) || 0;
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
      return { ok: false, error: "Το απόθεμα πρέπει να είναι μη αρνητικός ακέραιος." };
    }
  }
  // The number the form opened with — lets saveVariant leave stock alone
  // when only the price or SKU was edited (see its comment). Always sent in
  // the stored unit (steps for a length product), so it compares as is.
  const stockBeforeRaw = optionalText(formData.get("stockBefore"));
  const stockBefore = stockBeforeRaw != null && /^\d+$/.test(stockBeforeRaw) ? Number(stockBeforeRaw) : undefined;

  // Colour variants (COLOR_VARIANTS_SPEC.md). Lower-cased to match 0043's
  // CHECK. A colour's title is the name shoppers read next to the dot, so
  // the placeholder «Default» isn't allowed on one.
  const swatchHex = optionalText(formData.get("swatchHex"))?.toLowerCase() ?? null;
  if (swatchHex != null && !/^#[0-9a-f]{6}$/.test(swatchHex)) {
    return { ok: false, error: "Μη έγκυρο χρώμα." };
  }
  const variantTitle = optionalText(formData.get("variantTitle")) ?? "Default";
  if (swatchHex != null && variantTitle === "Default") {
    return { ok: false, error: "Γράψε το όνομα του χρώματος στην «Ονομασία παραλλαγής» (π.χ. Κόκκινο)." };
  }
  const imageId = optionalText(formData.get("imageId"));
  if (imageId != null && !/^[0-9a-f-]{36}$/i.test(imageId)) {
    return { ok: false, error: "Μη έγκυρη φωτογραφία." };
  }
  const eanResult = validateEan(formData.get("ean"));
  if ("error" in eanResult) return { ok: false, error: eanResult.error };

  try {
    await saveVariant(
      productId,
      {
        id: optionalText(formData.get("variantId")) ?? undefined,
        sku,
        title: variantTitle,
        priceCents,
        compareAtPriceCents: compareAt,
        stockQuantity,
        stockBefore,
        // «Κατόπιν παραγγελίας»: the owner's per-product choice (0036 lifted
        // 0033's ban). Only takes effect at stock 0 — lib/stock.ts.
        allowBackorder: formData.get("allowBackorder") === "on",
        isActive: formData.get("variantActive") !== "off",
        swatchHex,
        imageId,
        ean: eanResult.ean,
      },
      admin.id
    );
    await auditLog(admin.id, "variant.save", "product", productId, { sku });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/", "layout");
  // sku feeds the search index (buildSearchIndexEntry indexes variant SKUs).
  updateTag(SEARCH_CACHE_TAG);
  // Price/stock/SKU here all feed the Meta feed too, not just search.
  updateTag(META_FEED_CACHE_TAG);
  scheduleRestockNotifications();

  // Saved either way — the same barcode on another product is allowed
  // (0047) — but said, in case it was a typo.
  const sharing = eanResult.ean ? await otherProductsWithEan(eanResult.ean, productId) : [];
  if (sharing.length > 0) {
    const where = sharing.map((p) => `${p.title} (${p.sku})`).join(", ");
    return { ok: true, message: `Η παραλλαγή αποθηκεύτηκε. Ο ίδιος κωδικός EAN υπάρχει και στο: ${where}.` };
  }
  return { ok: true, message: "Η παραλλαγή αποθηκεύτηκε." };
}

/**
 * «Πώληση με το μέτρο» panel (LENGTH_SALES_SPEC.md). The form sends metres
 * («0,5», «1», «20»); stored as whole centimetres. See saveLengthRule for
 * what a change of unit does to stock and open carts.
 */
export async function saveLengthRuleAction(productId: string, formData: FormData): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const enabled = formData.get("enabled") === "on";
  const cm = (name: string) => {
    const n = Number(String(formData.get(name) ?? "").trim().replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
  };
  let rule = null;
  if (enabled) {
    const stepCm = cm("step");
    const minCm = cm("min");
    const maxCm = cm("max");
    if (stepCm == null || minCm == null || maxCm == null) {
      return { ok: false, error: "Συμπλήρωσε βήμα, ελάχιστο και μέγιστο μήκος σε μέτρα (π.χ. 0,5 — 1 — 20)." };
    }
    rule = { stepCm, minCm, maxCm };
  }

  try {
    await saveLengthRule(productId, rule, admin.id);
    await auditLog(admin.id, "product.length_rule", "product", productId, { rule });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/admin/products");
  revalidatePath("/", "layout");
  updateTag(SEARCH_CACHE_TAG);
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message: "Αποθηκεύτηκε." };
}

export async function deleteVariantAction(productId: string, variantId: string): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  try {
    await deleteVariant(productId, variantId);
    await auditLog(admin.id, "variant.delete", "product", productId, { variantId });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/", "layout");
  updateTag(SEARCH_CACHE_TAG);
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message: "Η παραλλαγή διαγράφηκε." };
}

/**
 * Unlike the single-path image fields on categories/homepage blocks, a
 * product has a list (shop.product_image) — so uploading immediately
 * inserts the row rather than filling in a field the surrounding form
 * saves later. There is no separate "save" step for an added image.
 */
export async function addProductImageAction(productId: string, formData: FormData): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Δεν επιλέχθηκε αρχείο." };
  }

  try {
    // The photo's file is named after the product (lib/images/names.ts); the
    // "product" slot also stores a JPEG copy beside the WebP, for Meta's
    // catalog, which takes only JPEG/PNG (lib/db/meta-feed.ts).
    const title = await getProductTitle(productId);
    const { path, bytes, width, height } = await uploadOptimizedImage(file, "product", title ?? file.name);
    await createMediaAsset({ storagePath: path, label: file.name, bytes });
    await addProductImage(productId, path, null, { width, height });
    await auditLog(admin.id, "product.image_add", "product", productId, { path });
  } catch (err) {
    // Same split as uploadMediaAction (media-actions.ts): UploadError is
    // already a specific, admin-facing message — the silent gap was the
    // generic fallback below, which previously logged nothing.
    if (err instanceof UploadError) return { ok: false, error: err.message };
    console.error("[admin] IMAGE_UPLOAD_FAILED", { productId, fileName: file.name, error: String(err) });
    return { ok: false, error: "Κάτι πήγε στραβά. Δοκίμασε ξανά." };
  }

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/", "layout");
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message: "Η εικόνα προστέθηκε." };
}

export async function deleteProductImageAction(productId: string, imageId: string): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  // Inside a try like every other action here: a database hiccup used to
  // throw out of this one and replace the whole editor with the error page.
  try {
    await deleteProductImage(productId, imageId);
    await auditLog(admin.id, "product.image_delete", "product", productId, { imageId });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/", "layout");
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message: "Η εικόνα διαγράφηκε." };
}

/** Longer than an alt text needs (~125 is the usual advice); a cap, not a target. */
const IMAGE_ALT_MAX = 150;

/**
 * The editor's per-photo alt field. The text lives on the photo itself, so
 * replacing a photo starts the new one empty (that is how the AI tool's alt
 * used to vanish unseen when the main photo was swapped) — this field shows
 * it and lets the admin fill it in again. Empty clears it back to the
 * product title fallback.
 */
export async function updateProductImageAltAction(
  productId: string,
  imageId: string,
  altText: string
): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  if (typeof altText !== "string") {
    return { ok: false, error: "Κάτι πήγε στραβά. Δοκίμασε ξανά." };
  }
  const alt = altText.replace(/\s+/g, " ").trim();
  if (alt.length > IMAGE_ALT_MAX) {
    return { ok: false, error: `Το alt είναι πολύ μεγάλο (έως ${IMAGE_ALT_MAX} χαρακτήρες).` };
  }
  try {
    await updateProductImageAlt(productId, imageId, alt || null);
    await auditLog(admin.id, "product.image_alt", "product", productId, { imageId });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/", "layout");
  return { ok: true, message: "Το alt αποθηκεύτηκε." };
}

/**
 * The editor's "make main" and ←/→ controls. The screen sends the whole new
 * order; the first photo becomes the main one shown on cards, search and
 * the Meta feed.
 */
export async function reorderProductImagesAction(productId: string, imageIds: string[]): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  if (!Array.isArray(imageIds) || !imageIds.every((id) => typeof id === "string")) {
    return { ok: false, error: "Κάτι πήγε στραβά. Δοκίμασε ξανά." };
  }
  try {
    await reorderProductImages(productId, imageIds);
    await auditLog(admin.id, "product.image_reorder", "product", productId, { imageIds });
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/", "layout");
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message: "Η σειρά των εικόνων αποθηκεύτηκε." };
}

// ---------------------------------------------------------------------------
// Bulk
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Quick edit — the product list's inline fields
// ---------------------------------------------------------------------------

export type QuickEdit =
  | { field: "title"; value: string }
  | { field: "price"; value: string }
  // `expected`: the stock the list showed, in the stored unit (steps for a
  // product sold by length) — see quickSetStock.
  | { field: "stock"; value: string; expected: number }
  | { field: "active"; value: boolean };

/**
 * One inline edit from the product list. The same validation as the full
 * editor's actions, field by field, and the same cache refresh as
 * saveProductAction/saveVariantAction, so the shop shows the change at once.
 */
export async function quickEditProductAction(productId: string, edit: QuickEdit): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }

  let slug: string;
  let message: string;
  try {
    switch (edit.field) {
      case "title": {
        const title = String(edit.value ?? "").trim();
        if (!title) return { ok: false, error: "Ο τίτλος είναι υποχρεωτικός." };
        ({ slug } = await quickRenameProduct(productId, title));
        await auditLog(admin.id, "product.quick.title", "product", productId, { title });
        message = "Το όνομα αποθηκεύτηκε.";
        break;
      }
      case "price": {
        const raw = String(edit.value ?? "").trim();
        const priceCents = priceToCents(raw);
        // priceToCents turns garbage into 0; a 0 € product is never meant.
        if (!raw || priceCents <= 0) return { ok: false, error: "Γράψε μια τιμή μεγαλύτερη από 0 (π.χ. 24,90)." };
        ({ slug } = await quickSetPrice(productId, priceCents));
        await auditLog(admin.id, "product.quick.price", "product", productId, { priceCents });
        message = "Η τιμή αποθηκεύτηκε.";
        break;
      }
      case "stock": {
        const stepCm = await getLengthStepCm(productId);
        const quantity =
          stepCm != null ? metresToSteps(String(edit.value ?? ""), stepCm) : Number(String(edit.value ?? "").trim());
        if (quantity == null || !Number.isInteger(quantity) || quantity < 0 || String(edit.value ?? "").trim() === "") {
          return {
            ok: false,
            error:
              stepCm != null
                ? `Το απόθεμα σε μέτρα πρέπει να είναι πολλαπλάσιο του ${formatMetres(1, stepCm)}.`
                : "Το απόθεμα πρέπει να είναι μη αρνητικός ακέραιος.",
          };
        }
        const result = await quickSetStock(productId, quantity, edit.expected, admin.id);
        slug = result.slug;
        await auditLog(admin.id, "product.quick.stock", "product", productId, { quantity });
        if (result.wasOutOfStock && quantity > 0) scheduleRestockNotifications();
        message = "Το απόθεμα αποθηκεύτηκε.";
        break;
      }
      case "active": {
        ({ slug } = await quickSetActive(productId, edit.value === true));
        await auditLog(admin.id, `product.quick.${edit.value ? "activate" : "deactivate"}`, "product", productId);
        message = edit.value ? "Το προϊόν ενεργοποιήθηκε." : "Το προϊόν απενεργοποιήθηκε.";
        break;
      }
    }
  } catch (err) {
    // A stale stock number is refreshed for the owner, so the retry sees the
    // real one.
    if (err instanceof CatalogError && err.code === "stale_stock") revalidatePath("/admin/products");
    return { ok: false, error: mapError(err) };
  }

  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath(`/proionta/${slug}`, "page");
  revalidatePath("/", "layout");
  // Title and active state feed the search index; price/stock the Meta feed.
  updateTag(SEARCH_CACHE_TAG);
  updateTag(META_FEED_CACHE_TAG);
  return { ok: true, message };
}

export type BulkOperation =
  | { kind: "activate" }
  | { kind: "deactivate" }
  | { kind: "category"; categoryId: string | null }
  | { kind: "collection"; collectionId: string }
  | { kind: "price"; mode: "percent" | "fixed"; value: number }
  | { kind: "stock"; quantity: number }
  | { kind: "archive" };

export async function bulkProductAction(ids: string[], op: BulkOperation): Promise<ActionResult> {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return { ok: false, error: "Η συνεδρία σου έληξε. Συνδέσου ξανά." };
  }
  if (ids.length === 0) return { ok: false, error: "Δεν έχεις επιλέξει προϊόντα." };

  try {
    let message: string;
    switch (op.kind) {
      case "activate": {
        const { affected } = await bulkSetActive(ids, true);
        message = `${affected} προϊόντα ενεργοποιήθηκαν.`;
        break;
      }
      case "deactivate": {
        const { affected } = await bulkSetActive(ids, false);
        message = `${affected} προϊόντα απενεργοποιήθηκαν.`;
        break;
      }
      case "category": {
        const { affected } = await bulkSetCategory(ids, op.categoryId);
        message = `${affected} προϊόντα άλλαξαν κατηγορία.`;
        break;
      }
      case "collection": {
        const { affected } = await bulkAddToCollection(ids, op.collectionId);
        message = `${affected} προϊόντα προστέθηκαν στη συλλογή.`;
        break;
      }
      case "price": {
        const { affected } = await bulkAdjustPrice(ids, op.mode, op.value);
        message = `Ενημερώθηκαν οι τιμές σε ${affected} παραλλαγές.`;
        break;
      }
      case "stock": {
        const { affected } = await bulkSetStock(ids, op.quantity, admin.id);
        message = `Ενημερώθηκε το απόθεμα σε ${affected} παραλλαγές.`;
        scheduleRestockNotifications();
        break;
      }
      case "archive": {
        const { deleted, deactivated } = await bulkArchive(ids);
        message =
          deactivated > 0
            ? `${deleted} διαγράφηκαν, ${deactivated} απενεργοποιήθηκαν (έχουν παραγγελίες).`
            : `${deleted} προϊόντα διαγράφηκαν.`;
        break;
      }
    }
    await auditLog(admin.id, `product.bulk.${op.kind}`, "product", ids.join(","), { count: ids.length });
    revalidatePath("/admin/products");
    revalidatePath("/", "layout");
    // activate/deactivate/archive all change search-index membership; the
    // others are harmless no-ops for search, but a bulk op runs rarely
    // enough that invalidating unconditionally isn't worth branching on.
    updateTag(SEARCH_CACHE_TAG);
    updateTag(META_FEED_CACHE_TAG);
    return { ok: true, message };
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
}
