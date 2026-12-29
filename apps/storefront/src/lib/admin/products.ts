import "server-only";
import { sql, transaction, type Tx } from "@/lib/db/client";
import { productMatches } from "@/lib/admin/search-sql";
import { normalizeSearchText } from "@/lib/search";
import { daysSince } from "@/lib/dates";
import { publicImageUrl } from "@/lib/storage/urls";
import { stepPriceCents, type LengthRule } from "@/lib/length";
import {
  NEW_ARRIVAL_PREDICATE,
  SALE_PREDICATE,
  VARIANT_AVAILABLE_PREDICATE,
  getNewArrivalWindowDays,
} from "@/lib/db/catalog";

/**
 * Admin catalog queries and mutations.
 *
 * Reads here differ from the storefront's on purpose: the admin sees
 * inactive products, out-of-stock variants and everything else the shop
 * hides. Never reuse a storefront query for an admin list — the filters that
 * make a storefront correct make an admin blind.
 */

export type AdminProductRow = {
  id: string;
  slug: string;
  title: string;
  isActive: boolean;
  categoryName: string | null;
  categorySlug: string | null;
  /** The first variant's SKU — the «Κωδικός προϊόντος» the product page shows. */
  code: string | null;
  variantCount: number;
  minPriceCents: number | null;
  maxPriceCents: number | null;
  onSale: boolean;
  totalStock: number;
  /** Sold by length: totalStock is in steps of this many cm. */
  lengthStepCm: number | null;
  imageCount: number;
  /** The main photo (first by position, as on the storefront), for the list's thumbnail. */
  imageUrl: string | null;
  createdAt: string;
};

export type ProductListFilters = {
  q?: string;
  status?: "all" | "active" | "inactive";
  stock?: "all" | "low" | "out";
  categoryId?: string;
  collectionId?: string;
  /** Dynamic collections. Same rules as the storefront — see lib/db/catalog.ts. */
  dynamic?: "sale" | "new";
  /** Only the products ticked «Best sellers» in the product editor. */
  bestSellersOnly?: boolean;
  /** Products with this detail still empty. */
  missing?: ProductGap;
  sort?: "newest" | "title" | "price-asc" | "price-desc" | "stock-asc";
  page?: number;
  perPage?: number;
};

export const PRODUCT_GAPS = ["ean", "weight", "image", "description", "seo"] as const;
export type ProductGap = (typeof PRODUCT_GAPS)[number];

function missingClause(gap: ProductGap) {
  switch (gap) {
    case "ean":
      return sql`EXISTS (SELECT 1 FROM shop.product_variant v
                       WHERE v.product_id = p.id AND v.is_active AND COALESCE(v.ean, '') = '')`;
    case "weight": return sql`p.weight_grams IS NULL`;
    case "image": return sql`NOT EXISTS (SELECT 1 FROM shop.product_image i WHERE i.product_id = p.id)`;
    case "description": return sql`COALESCE(btrim(p.description), '') = ''`;
    case "seo":
      return sql`NOT EXISTS (SELECT 1 FROM shop.seo_meta s
                           WHERE s.resource_type = 'product' AND s.resource_id = p.id::text
                             AND COALESCE(s.seo_title, '') <> '' AND COALESCE(s.meta_description, '') <> '')`;
  }
}

// Always ends in p.id: rows that tie (same stock, same price) would otherwise
// be free to repeat on one page and go missing from the next.
function orderBy(sort: ProductListFilters["sort"]) {
  switch (sort) {
    case "title": return sql`ORDER BY p.title COLLATE "el-GR-x-icu" ASC, p.id`;
    case "price-asc": return sql`ORDER BY min_price_cents ASC NULLS LAST, p.id`;
    case "price-desc": return sql`ORDER BY min_price_cents DESC NULLS LAST, p.id`;
    case "stock-asc": return sql`ORDER BY total_stock ASC, p.id`;
    default: return sql`ORDER BY p.created_at DESC, p.id`;
  }
}

/** Text search: see productMatches (lib/admin/search-sql.ts). */
export async function listProducts(filters: ProductListFilters = {}): Promise<{
  products: AdminProductRow[];
  total: number;
  page: number;
  perPage: number;
}> {
  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(100, Math.max(10, filters.perPage ?? 25));
  const offset = (page - 1) * perPage;

  const rows = (await sql`
    SELECT p.id, p.slug, p.title, p.is_active, p.created_at,
           c.name AS category_name, c.slug AS category_slug,
           (SELECT v.sku FROM shop.product_variant v WHERE v.product_id = p.id
             ORDER BY v.position, v.created_at LIMIT 1) AS code,
           (SELECT COUNT(*) FROM shop.product_variant v WHERE v.product_id = p.id)::int AS variant_count,
           (SELECT MIN(v.price_cents) FROM shop.product_variant v WHERE v.product_id = p.id) AS min_price_cents,
           (SELECT MAX(v.price_cents) FROM shop.product_variant v WHERE v.product_id = p.id) AS max_price_cents,
           (SELECT COUNT(*) > 0 FROM shop.product_variant v
             WHERE v.product_id = p.id AND v.compare_at_price_cents > v.price_cents) AS on_sale,
           COALESCE((SELECT SUM(v.stock_quantity) FROM shop.product_variant v WHERE v.product_id = p.id), 0)::int AS total_stock,
           (SELECT COUNT(*) FROM shop.product_image i WHERE i.product_id = p.id)::int AS image_count,
           (SELECT i.storage_path FROM shop.product_image i
             WHERE i.product_id = p.id ORDER BY i.position LIMIT 1) AS image_path,
           p.length_step_cm,
           COUNT(*) OVER () AS total_count
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE TRUE
       ${filters.status === "active" ? sql`AND p.is_active` : sql``}
       ${filters.status === "inactive" ? sql`AND NOT p.is_active` : sql``}
       ${filters.categoryId ? sql`AND (p.category_id = ${filters.categoryId}
         OR p.id IN (SELECT product_id FROM shop.product_extra_category WHERE category_id = ${filters.categoryId}))` : sql``}
       ${filters.dynamic === "sale" ? sql`AND ${SALE_PREDICATE}` : sql``}
       ${filters.dynamic === "new" ? sql`AND ${NEW_ARRIVAL_PREDICATE}` : sql``}
       ${filters.bestSellersOnly ? sql`AND p.is_best_seller` : sql``}
       ${filters.collectionId
         ? sql`AND EXISTS (SELECT 1 FROM shop.product_collection pc
                            WHERE pc.product_id = p.id AND pc.collection_id = ${filters.collectionId})`
         : sql``}
       ${filters.stock === "out"
         ? sql`AND NOT EXISTS (SELECT 1 FROM shop.product_variant v
                                WHERE v.product_id = p.id AND ${VARIANT_AVAILABLE_PREDICATE})`
         : sql``}
       ${filters.stock === "low"
         // «Κατόπιν παραγγελίας» products count too: while they have stock,
         // the stock is their limit like any other product's (lib/stock.ts).
         ? sql`AND EXISTS (SELECT 1 FROM shop.product_variant v
                            WHERE v.product_id = p.id
                              AND v.stock_quantity > 0 AND v.stock_quantity <= 5)`
         : sql``}
       ${filters.missing ? sql`AND ${missingClause(filters.missing)}` : sql``}
       AND ${productMatches(filters.q)}
     ${orderBy(filters.sort)}
     LIMIT ${perPage} OFFSET ${offset}
  `) as unknown as Array<{
    id: string; slug: string; title: string; is_active: boolean; created_at: Date;
    category_name: string | null; category_slug: string | null; code: string | null; variant_count: number;
    min_price_cents: number | null; max_price_cents: number | null; on_sale: boolean;
    total_stock: number; image_count: number; image_path: string | null; total_count: string;
    length_step_cm: number | null;
  }>;

  return {
    products: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      isActive: r.is_active,
      categoryName: r.category_name,
      categorySlug: r.category_slug,
      code: r.code,
      variantCount: r.variant_count,
      minPriceCents: r.min_price_cents,
      maxPriceCents: r.max_price_cents,
      onSale: r.on_sale,
      totalStock: r.total_stock,
      lengthStepCm: r.length_step_cm,
      imageCount: r.image_count,
      imageUrl: publicImageUrl(r.image_path),
      createdAt: new Date(r.created_at).toISOString(),
    })),
    total: rows.length > 0 ? Number(rows[0].total_count) : 0,
    page,
    perPage,
  };
}

// ---------------------------------------------------------------------------
// Single product (editor)
// ---------------------------------------------------------------------------

export type AdminVariant = {
  id: string;
  sku: string;
  title: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockQuantity: number;
  allowBackorder: boolean;
  position: number;
  isActive: boolean;
  /** Colour dot (#rrggbb) — set means this variant is a colour (0043). */
  swatchHex: string | null;
  /** The product photo that shows this colour, if one was picked. */
  imageId: string | null;
  /** Barcode number (0046), digits only. Null until the owner enters one. */
  ean: string | null;
};

export type AdminProductImage = {
  id: string;
  storagePath: string;
  altText: string | null;
  position: number;
};

export type AdminProductDetail = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  categoryId: string | null;
  isActive: boolean;
  isNewOverride: boolean;
  isBestSeller: boolean;
  /** Sold by length (0044, LENGTH_SALES_SPEC.md): variant prices are per
   *  metre and stock is in steps of `stepCm`. Null = sold by the piece. */
  length: LengthRule | null;
  // Internal, business-only identifier (e.g. "MH-00125") — separate from
  // variant SKU, never customer-facing. Nullable/unset for most products.
  internalCode: string | null;
  vatRate: number | null;
  brand: string | null;
  material: string | null;
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  diameterCm: number | null;
  originCountry: string | null;
  shippingClass: "standard" | "heavy" | "large" | "custom";
  shippingCostCents: number | null;
  badgeLabel: string | null;
  badgeTone: "accent" | "success" | "neutral";
  warrantyText: string | null;
  downloadsUrl: string | null;
  // Per-product overrides of the PDP delivery/returns/payment line — null
  // means "use the site-wide default" (Settings → Content → Πληροφορίες
  // προϊόντος).
  deliveryTextOverride: string | null;
  returnsTextOverride: string | null;
  paymentTextOverride: string | null;
  hideFromSearch: boolean;
  isSearchBoosted: boolean;
  createdAt: string;
  /** Days since creation, computed server-side: doing this at client render
   *  time is impure and would hydrate inconsistently (caught by
   *  react-hooks/purity). Feeds the NEW ARRIVALS explanation only. */
  ageDays: number;
  /** Admin-configured NEW ARRIVALS window (shop.site_setting.new_arrival_window_days),
   *  fed to the same explanation — see DynamicMembership.tsx. */
  newArrivalWindowDays: number;
  updatedAt: string;
  variants: AdminVariant[];
  images: AdminProductImage[];
  collectionIds: string[];
  /** Other category pages it is also listed on (shop.product_extra_category). */
  extraCategoryIds: string[];
  seo: {
    seoTitle: string | null;
    metaDescription: string | null;
    ogTitle: string | null;
    ogDescription: string | null;
    keywords: string | null;
    robots: "index" | "noindex";
  } | null;
};

export async function getProductForEdit(id: string): Promise<AdminProductDetail | null> {
  const rows = (await sql`
    SELECT p.*,
      COALESCE((
        SELECT json_agg(json_build_object(
          'id', v.id, 'sku', v.sku, 'title', v.title, 'priceCents', v.price_cents,
          'compareAtPriceCents', v.compare_at_price_cents, 'stockQuantity', v.stock_quantity,
          'allowBackorder', v.allow_backorder, 'position', v.position, 'isActive', v.is_active,
          'swatchHex', v.swatch_hex, 'imageId', v.image_id, 'ean', v.ean
        ) ORDER BY v.position, v.created_at)
        FROM shop.product_variant v WHERE v.product_id = p.id), '[]'::json) AS variants,
      COALESCE((
        SELECT json_agg(json_build_object(
          'id', i.id, 'storagePath', i.storage_path, 'altText', i.alt_text, 'position', i.position
        ) ORDER BY i.position)
        FROM shop.product_image i WHERE i.product_id = p.id), '[]'::json) AS images,
      COALESCE((
        SELECT json_agg(pc.collection_id)
        FROM shop.product_collection pc WHERE pc.product_id = p.id), '[]'::json) AS collection_ids,
      COALESCE((
        SELECT json_agg(xc.category_id ORDER BY xc.created_at, xc.category_id)
        FROM shop.product_extra_category xc WHERE xc.product_id = p.id), '[]'::json) AS extra_category_ids,
      (SELECT row_to_json(s) FROM (
         SELECT seo_title AS "seoTitle", meta_description AS "metaDescription",
                og_title AS "ogTitle", og_description AS "ogDescription",
                keywords, robots
           FROM shop.seo_meta
          WHERE resource_type = 'product' AND resource_id = p.id::text) s) AS seo
    FROM shop.product p WHERE p.id = ${id}`) as unknown as Array<
    Record<string, unknown> & {
      variants: AdminVariant[];
      images: AdminProductImage[];
      collection_ids: string[];
      extra_category_ids: string[];
      seo: AdminProductDetail["seo"];
    }
  >;

  const r = rows[0];
  if (!r) return null;

  const newArrivalWindowDays = await getNewArrivalWindowDays();

  return {
    id: r.id as string,
    slug: r.slug as string,
    title: r.title as string,
    description: (r.description as string) ?? null,
    categoryId: (r.category_id as string) ?? null,
    isActive: r.is_active as boolean,
    isNewOverride: r.is_new_override as boolean,
    isBestSeller: r.is_best_seller as boolean,
    length:
      r.length_step_cm != null
        ? {
            stepCm: r.length_step_cm as number,
            minCm: r.length_min_cm as number,
            maxCm: r.length_max_cm as number,
          }
        : null,
    internalCode: (r.internal_code as string) ?? null,
    vatRate: r.vat_rate != null ? Number(r.vat_rate) : null,
    brand: (r.brand as string) ?? null,
    material: (r.material as string) ?? null,
    weightGrams: (r.weight_grams as number) ?? null,
    lengthCm: r.length_cm != null ? Number(r.length_cm) : null,
    widthCm: r.width_cm != null ? Number(r.width_cm) : null,
    heightCm: r.height_cm != null ? Number(r.height_cm) : null,
    diameterCm: r.diameter_cm != null ? Number(r.diameter_cm) : null,
    originCountry: (r.origin_country as string) ?? null,
    shippingClass: ((r.shipping_class as string) ?? "standard") as AdminProductDetail["shippingClass"],
    shippingCostCents: (r.shipping_cost_cents as number) ?? null,
    badgeLabel: (r.badge_label as string) ?? null,
    badgeTone: (r.badge_tone as AdminProductDetail["badgeTone"]) ?? "neutral",
    warrantyText: (r.warranty_text as string) ?? null,
    downloadsUrl: (r.downloads_url as string) ?? null,
    deliveryTextOverride: (r.delivery_text_override as string) ?? null,
    returnsTextOverride: (r.returns_text_override as string) ?? null,
    paymentTextOverride: (r.payment_text_override as string) ?? null,
    hideFromSearch: r.hide_from_search as boolean,
    isSearchBoosted: r.is_search_boosted as boolean,
    createdAt: new Date(r.created_at as string).toISOString(),
    ageDays: daysSince(r.created_at as string),
    newArrivalWindowDays,
    updatedAt: new Date(r.updated_at as string).toISOString(),
    variants: r.variants,
    images: r.images,
    collectionIds: r.collection_ids ?? [],
    extraCategoryIds: r.extra_category_ids ?? [],
    seo: r.seo,
  };
}

// ---------------------------------------------------------------------------
// Product images
// ---------------------------------------------------------------------------

/**
 * Appends after the current last image. Position 0 is the primary image
 * (shown on cards/search — see 0001_init.sql), so a product's first upload
 * becomes primary automatically without any explicit "set as primary" step.
 */
export async function addProductImage(
  productId: string,
  storagePath: string,
  altText: string | null = null,
  size: { width: number | null; height: number | null } = { width: null, height: null }
): Promise<void> {
  const [{ next }] = await sql<{ next: number }[]>`
    SELECT COALESCE(MAX(position) + 1, 0)::int AS next FROM shop.product_image WHERE product_id = ${productId}`;
  await sql`
    INSERT INTO shop.product_image (product_id, storage_path, alt_text, position, width, height)
    VALUES (${productId}, ${storagePath}, ${altText}, ${next}, ${size.width}, ${size.height})`;
}

/** What a new photo's file is named after (lib/images/names.ts). */
export async function getProductTitle(productId: string): Promise<string | null> {
  const [row] = await sql<{ title: string }[]>`SELECT title FROM shop.product WHERE id = ${productId}`;
  return row?.title ?? null;
}

/** Scoped to the product, so a stale or crafted id can't remove another product's photo. */
export async function deleteProductImage(productId: string, imageId: string): Promise<void> {
  await sql`DELETE FROM shop.product_image WHERE id = ${imageId} AND product_id = ${productId}`;
}

/**
 * Rewrites every photo's position from the order given — first = the main
 * photo (position 0, see 0001_init.sql). All-or-nothing: `imageIds` must be
 * exactly this product's photos, so a screen that missed an upload made in
 * another tab can't leave two photos sharing a position.
 */
export async function reorderProductImages(productId: string, imageIds: string[]): Promise<void> {
  await transaction(async (tx) => {
    const rows = await tx<{ id: string }[]>`
      SELECT id FROM shop.product_image WHERE product_id = ${productId} FOR UPDATE`;
    const current = new Set(rows.map((r) => r.id));
    if (imageIds.length !== current.size || new Set(imageIds).size !== imageIds.length || !imageIds.every((id) => current.has(id))) {
      throw new CatalogError("Product images changed", "stale_images");
    }
    for (const [position, id] of imageIds.entries()) {
      await tx`UPDATE shop.product_image SET position = ${position} WHERE id = ${id}`;
    }
  });
}

/**
 * The one write path for a photo's alt text: the AI SEO tool (main photo
 * only) and the editor's per-photo field both go through here. Null clears
 * it, and the storefront then falls back to the product's title
 * (ProductGallery). Scoped to the product like deleteProductImage, so a
 * stale or crafted id can't touch another product's photo.
 */
export async function updateProductImageAlt(
  productId: string,
  imageId: string,
  altText: string | null
): Promise<void> {
  await sql`
    UPDATE shop.product_image SET alt_text = ${altText}
     WHERE id = ${imageId} AND product_id = ${productId}`;
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export class CatalogError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "duplicate_slug"
      | "duplicate_sku"
      | "duplicate_internal_code"
      | "not_found"
      | "last_variant"
      | "stale_images"
      // Sold by length: a variant price that doesn't split into whole-cent
      // steps (2,99 €/μ in 0,5 μ steps), or limits that don't fit the step.
      | "price_not_divisible"
      | "invalid_length_rule"
      // Quick edit (the product list): price and stock are edited in the
      // list only for a product with exactly one variant.
      | "multiple_variants"
      // A sale's original price must stay above the selling price.
      | "compare_at_not_above"
      // The stock changed (a sale, another tab) after the list was loaded.
      | "stale_stock"
  ) {
    super(message);
  }
}

/** URL-safe slug from a Greek title. Transliterates rather than stripping — a
 *  Greek title must not collapse to an empty slug. */
export function slugify(input: string): string {
  const map: Record<string, string> = {
    α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i",
    κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s",
    ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
  };
  return normalizeSearchText(input)
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export type ProductInput = {
  title: string;
  slug: string;
  description: string | null;
  categoryId: string | null;
  isActive: boolean;
  isNewOverride: boolean;
  isBestSeller: boolean;
  internalCode: string | null;
  brand: string | null;
  material: string | null;
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  diameterCm: number | null;
  originCountry: string | null;
  shippingClass: "standard" | "heavy" | "large" | "custom";
  shippingCostCents: number | null;
  badgeLabel: string | null;
  badgeTone: "accent" | "success" | "neutral";
  warrantyText: string | null;
  downloadsUrl: string | null;
  deliveryTextOverride: string | null;
  returnsTextOverride: string | null;
  paymentTextOverride: string | null;
  hideFromSearch: boolean;
  isSearchBoosted: boolean;
  collectionIds: string[];
  extraCategoryIds: string[];
  seo: {
    seoTitle: string | null;
    metaDescription: string | null;
    ogTitle: string | null;
    ogDescription: string | null;
    keywords: string | null;
    robots: "index" | "noindex";
  };
};

export async function updateProduct(id: string, input: ProductInput): Promise<void> {
  await transaction(async (tx) => {
    const dupe = await tx<{ id: string }[]>`
      SELECT id FROM shop.product WHERE slug = ${input.slug} AND id <> ${id}`;
    if (dupe.length > 0) throw new CatalogError("Slug already in use", "duplicate_slug");

    if (input.internalCode) {
      const dupeCode = await tx<{ id: string }[]>`
        SELECT id FROM shop.product WHERE internal_code = ${input.internalCode} AND id <> ${id}`;
      if (dupeCode.length > 0) throw new CatalogError("Internal code already in use", "duplicate_internal_code");
    }

    const updated = await tx`
      UPDATE shop.product SET
        title = ${input.title}, slug = ${input.slug}, description = ${input.description},
        category_id = ${input.categoryId}, is_active = ${input.isActive},
        is_new_override = ${input.isNewOverride}, is_best_seller = ${input.isBestSeller}, internal_code = ${input.internalCode}, brand = ${input.brand}, material = ${input.material},
        weight_grams = ${input.weightGrams}, length_cm = ${input.lengthCm},
        width_cm = ${input.widthCm}, height_cm = ${input.heightCm}, diameter_cm = ${input.diameterCm},
        origin_country = ${input.originCountry}, badge_label = ${input.badgeLabel},
        badge_tone = ${input.badgeTone}, warranty_text = ${input.warrantyText},
        downloads_url = ${input.downloadsUrl}, hide_from_search = ${input.hideFromSearch},
        is_search_boosted = ${input.isSearchBoosted},
        shipping_class = ${input.shippingClass},
        shipping_cost_cents = ${input.shippingCostCents},
        delivery_text_override = ${input.deliveryTextOverride},
        returns_text_override = ${input.returnsTextOverride},
        payment_text_override = ${input.paymentTextOverride}
      WHERE id = ${id}`;
    if (updated.count === 0) throw new CatalogError("Product not found", "not_found");

    await tx`DELETE FROM shop.product_collection WHERE product_id = ${id}`;
    for (const collectionId of input.collectionIds) {
      await tx`INSERT INTO shop.product_collection (product_id, collection_id)
               VALUES (${id}, ${collectionId}) ON CONFLICT DO NOTHING`;
    }

    // Its own category is never also an extra one. Existing rows keep their
    // created_at, so the editor lists them in the order they were added.
    const extraIds = input.extraCategoryIds.filter((c) => c !== input.categoryId);
    await tx`DELETE FROM shop.product_extra_category
              WHERE product_id = ${id} AND NOT (category_id = ANY(${extraIds}::uuid[]))`;
    for (const categoryId of extraIds) {
      await tx`INSERT INTO shop.product_extra_category (product_id, category_id)
               VALUES (${id}, ${categoryId}) ON CONFLICT DO NOTHING`;
    }

    const s = input.seo;
    const hasSeo = s.seoTitle || s.metaDescription || s.ogTitle || s.ogDescription || s.keywords || s.robots === "noindex";
    if (hasSeo) {
      await tx`
        INSERT INTO shop.seo_meta (resource_type, resource_id, seo_title, meta_description,
                                   og_title, og_description, keywords, robots)
        VALUES ('product', ${id}, ${s.seoTitle}, ${s.metaDescription}, ${s.ogTitle},
                ${s.ogDescription}, ${s.keywords}, ${s.robots})
        ON CONFLICT (resource_type, resource_id) DO UPDATE SET
          seo_title = EXCLUDED.seo_title, meta_description = EXCLUDED.meta_description,
          og_title = EXCLUDED.og_title, og_description = EXCLUDED.og_description,
          keywords = EXCLUDED.keywords, robots = EXCLUDED.robots, updated_at = now()`;
    } else {
      // All fields cleared — remove the row rather than leaving an empty
      // override that silently shadows the page's own metadata.
      await tx`DELETE FROM shop.seo_meta WHERE resource_type = 'product' AND resource_id = ${id}`;
    }
  });
}

export async function createProduct(input: {
  title: string;
  slug: string;
  sku: string;
  priceCents: number;
  stockQuantity: number;
  categoryId: string | null;
  internalCode?: string | null;
  ean?: string | null;
  adminUserId: string;
}): Promise<string> {
  return transaction(async (tx) => {
    const dupeSlug = await tx<{ id: string }[]>`SELECT id FROM shop.product WHERE slug = ${input.slug}`;
    if (dupeSlug.length > 0) throw new CatalogError("Slug already in use", "duplicate_slug");
    const dupeSku = await tx<{ id: string }[]>`SELECT id FROM shop.product_variant WHERE sku = ${input.sku}`;
    if (dupeSku.length > 0) throw new CatalogError("SKU already in use", "duplicate_sku");
    if (input.internalCode) {
      const dupeCode = await tx<{ id: string }[]>`
        SELECT id FROM shop.product WHERE internal_code = ${input.internalCode}`;
      if (dupeCode.length > 0) throw new CatalogError("Internal code already in use", "duplicate_internal_code");
    }

    const [p] = await tx<{ id: string }[]>`
      INSERT INTO shop.product (title, slug, category_id, is_active, internal_code)
      VALUES (${input.title}, ${input.slug}, ${input.categoryId}, false, ${input.internalCode ?? null})
      RETURNING id`;

    // Every product has at least one variant — the storefront's price and
    // stock live there, so a product without one is unsellable and invisible.
    const [v] = await tx<{ id: string }[]>`
      INSERT INTO shop.product_variant (product_id, sku, title, price_cents, stock_quantity, ean)
      VALUES (${p.id}, ${input.sku}, 'Default', ${input.priceCents}, ${input.stockQuantity}, ${input.ean ?? null})
      RETURNING id`;
    await logStartingStock(tx, v.id, input.stockQuantity, input.adminUserId);

    return p.id;
  });
}

/**
 * The other products already carrying this barcode — a warning for the
 * owner, never a block (0047): suppliers print one EAN for every colour,
 * and the owner sometimes lists each colour as its own product. A match
 * may still be a typo, so the save says where else the code is.
 */
export async function otherProductsWithEan(
  ean: string,
  productId: string
): Promise<{ title: string; sku: string }[]> {
  return sql<{ title: string; sku: string }[]>`
    SELECT DISTINCT ON (p.id) p.title, v.sku
      FROM shop.product_variant v
      JOIN shop.product p ON p.id = v.product_id
     WHERE v.ean = ${ean} AND v.product_id <> ${productId}
     ORDER BY p.id, v.position`;
}

/**
 * A new variant's opening stock is a stock change like any other, so it
 * gets its line in the history too — otherwise the history of a product
 * created with 20 units would start at the first sale and never add up.
 */
async function logStartingStock(tx: Tx, variantId: string, quantity: number, adminUserId: string) {
  if (quantity === 0) return;
  await tx`
    INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id, note)
    VALUES (${variantId}, ${quantity}, 'manual', ${adminUserId}, 'Αρχικό απόθεμα')`;
}

/**
 * Category name (+ parent, for "Parent > Child" context) and collection
 * titles for a product — AdminProductDetail only carries IDs for both
 * (categoryId, collectionIds), and the AI SEO prompt needs real names, not
 * IDs. Small, separate lookup rather than bloating getProductForEdit's
 * already-large query for a feature that isn't on by default.
 */
export async function getProductPromptContext(productId: string): Promise<{
  categoryName: string | null;
  parentCategoryName: string | null;
  collectionTitles: string[];
}> {
  const [row] = await sql<{ category_name: string | null; parent_category_name: string | null }[]>`
    SELECT c.name AS category_name, pc.name AS parent_category_name
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
      LEFT JOIN shop.category pc ON pc.id = c.parent_id
     WHERE p.id = ${productId}`;

  const collections = await sql<{ title: string }[]>`
    SELECT col.title FROM shop.product_collection link
    JOIN shop.collection col ON col.id = link.collection_id
    WHERE link.product_id = ${productId}`;

  return {
    categoryName: row?.category_name ?? null,
    parentCategoryName: row?.parent_category_name ?? null,
    collectionTitles: collections.map((c) => c.title),
  };
}

/**
 * Persists whichever of the AI-generated fields the admin chose to keep —
 * deliberately its own small function rather than routing through
 * updateProduct(), which requires the entire ProductInput shape (shipping,
 * badges, collections, ...) and would silently blank anything not passed.
 * COALESCE means an omitted key here leaves that column untouched.
 */
export async function updateProductAiSeoContent(
  productId: string,
  fields: { title?: string; description?: string; slug?: string; seoTitle?: string; metaDescription?: string }
): Promise<void> {
  await transaction(async (tx) => {
    if (fields.slug) {
      const dupe = await tx<{ id: string }[]>`
        SELECT id FROM shop.product WHERE slug = ${fields.slug} AND id <> ${productId}`;
      if (dupe.length > 0) throw new CatalogError("Slug already in use", "duplicate_slug");
    }

    if (fields.title !== undefined || fields.description !== undefined || fields.slug !== undefined) {
      const updated = await tx`
        UPDATE shop.product SET
          title = COALESCE(${fields.title ?? null}, title),
          description = COALESCE(${fields.description ?? null}, description),
          slug = COALESCE(${fields.slug ?? null}, slug)
        WHERE id = ${productId}`;
      if (updated.count === 0) throw new CatalogError("Product not found", "not_found");
    }

    if (fields.seoTitle !== undefined || fields.metaDescription !== undefined) {
      await tx`
        INSERT INTO shop.seo_meta (resource_type, resource_id, seo_title, meta_description)
        VALUES ('product', ${productId}, ${fields.seoTitle ?? null}, ${fields.metaDescription ?? null})
        ON CONFLICT (resource_type, resource_id) DO UPDATE SET
          seo_title = COALESCE(EXCLUDED.seo_title, shop.seo_meta.seo_title),
          meta_description = COALESCE(EXCLUDED.meta_description, shop.seo_meta.meta_description),
          updated_at = now()`;
    }
  });
}

/**
 * Who currently holds a given internal code, for the "Code already in use"
 * live-check UI — cheap, read-only, no error thrown for the normal
 * "available" case (that's not exceptional, it's the common answer).
 */
export async function findProductByInternalCode(
  code: string,
  excludeProductId?: string
): Promise<{ id: string; title: string } | null> {
  const [row] = await sql<{ id: string; title: string }[]>`
    SELECT id, title FROM shop.product
     WHERE internal_code = ${code} ${excludeProductId ? sql`AND id <> ${excludeProductId}` : sql``}
     LIMIT 1`;
  return row ?? null;
}

/**
 * Single-product delete, for the "Delete Product" action inside the
 * duplicate-internal-code warning. Same reference-check as bulkArchive
 * (below): a product with real order history is soft-deactivated instead
 * of hard-deleted, so deleting the *other* product holding a clashing code
 * never quietly erases real sales data.
 */
export async function deleteProductById(id: string): Promise<{ deleted: boolean; deactivated: boolean }> {
  return transaction(async (tx) => {
    const referenced = await tx<{ id: string }[]>`
      SELECT 1 AS id FROM shop.order_item WHERE product_id = ${id} LIMIT 1`;
    if (referenced.length > 0) {
      await tx`UPDATE shop.product SET is_active = false WHERE id = ${id}`;
      return { deleted: false, deactivated: true };
    }
    const res = await tx`DELETE FROM shop.product WHERE id = ${id}`;
    if (res.count === 0) throw new CatalogError("Product not found", "not_found");
    return { deleted: true, deactivated: false };
  });
}

/**
 * The product editor's variant form (price, SKU, stock…).
 *
 * Stock is written only when the admin actually changed the number:
 * `stockBefore` is what the form showed when it opened, and if the submitted
 * stock still equals it, the row's current stock is kept. The form used to
 * write its number back every time, so a sale made while someone was fixing
 * a price was silently undone on save. A changed number is recorded in
 * shop.inventory_movement like every other stock change (it used to skip it).
 */
export async function saveVariant(
  productId: string,
  variant: {
    id?: string;
    sku: string;
    title: string;
    priceCents: number;
    compareAtPriceCents: number | null;
    stockQuantity: number;
    stockBefore?: number;
    allowBackorder: boolean;
    isActive: boolean;
    swatchHex: string | null;
    imageId: string | null;
    ean: string | null;
  },
  adminUserId: string
): Promise<void> {
  await transaction(async (tx) => {
    // The colour's photo must be one of this product's own photos — the id
    // comes from the browser, and the FK alone would accept any product's.
    if (variant.imageId) {
      const own = await tx`
        SELECT 1 FROM shop.product_image WHERE id = ${variant.imageId} AND product_id = ${productId}`;
      if (own.length === 0) throw new CatalogError("Image not found", "not_found");
    }

    const dupe = await tx<{ id: string }[]>`
      SELECT id FROM shop.product_variant
       WHERE sku = ${variant.sku} ${variant.id ? tx`AND id <> ${variant.id}` : tx``}`;
    if (dupe.length > 0) throw new CatalogError("SKU already in use", "duplicate_sku");

    if (variant.id) {
      const [current] = await tx<{ stock_quantity: number }[]>`
        SELECT stock_quantity FROM shop.product_variant
         WHERE id = ${variant.id} AND product_id = ${productId} FOR UPDATE`;
      if (!current) throw new CatalogError("Variant not found", "not_found");
      const stockEdited = variant.stockBefore === undefined || variant.stockQuantity !== variant.stockBefore;
      const stock = stockEdited ? variant.stockQuantity : current.stock_quantity;

      await tx`
        UPDATE shop.product_variant SET
          sku = ${variant.sku}, title = ${variant.title}, price_cents = ${variant.priceCents},
          compare_at_price_cents = ${variant.compareAtPriceCents},
          stock_quantity = ${stock}, allow_backorder = ${variant.allowBackorder},
          is_active = ${variant.isActive},
          swatch_hex = ${variant.swatchHex}, image_id = ${variant.imageId},
          ean = ${variant.ean}
        WHERE id = ${variant.id}`;
      if (stock !== current.stock_quantity) {
        await tx`
          INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id)
          VALUES (${variant.id}, ${stock - current.stock_quantity}, 'manual', ${adminUserId})`;
      }
      return;
    }

    const [{ next }] = await tx<{ next: number }[]>`
      SELECT COALESCE(MAX(position), -1) + 1 AS next FROM shop.product_variant WHERE product_id = ${productId}`;
    const [created] = await tx<{ id: string }[]>`
      INSERT INTO shop.product_variant (product_id, sku, title, price_cents,
        compare_at_price_cents, stock_quantity, allow_backorder, is_active, position,
        swatch_hex, image_id, ean)
      VALUES (${productId}, ${variant.sku}, ${variant.title}, ${variant.priceCents},
        ${variant.compareAtPriceCents}, ${variant.stockQuantity}, ${variant.allowBackorder},
        ${variant.isActive}, ${next}, ${variant.swatchHex}, ${variant.imageId}, ${variant.ean})
      RETURNING id`;
    await logStartingStock(tx, created.id, variant.stockQuantity, adminUserId);
  });
}

/**
 * «Πώληση με το μέτρο» (LENGTH_SALES_SPEC.md): switches a product between
 * sold by the piece (`rule` null) and sold by length, or changes its step
 * and limits.
 *
 * Stock is counted in steps, so when the unit changes, the number has to
 * follow it:
 * - from one step size to another (0,5 μ → 0,25 μ), stock is rescaled to
 *   the same length, rounded down to whole steps;
 * - between pieces and metres the old number means something else (3
 *   pieces is not 3 metres), so stock goes to 0 and the owner enters it in
 *   metres. Both are written to the stock history like any other change.
 *
 * Open carts lose this product when the unit or step changes: their lines
 * were priced and counted in the old unit, and charging an old step price
 * for a new length is exactly what must never happen. Changing only the
 * min/max keeps carts; the cart and checkout re-check limits anyway.
 */
export async function saveLengthRule(productId: string, rule: LengthRule | null, adminUserId: string): Promise<void> {
  await transaction(async (tx) => {
    const [p] = await tx<{ length_step_cm: number | null }[]>`
      SELECT length_step_cm FROM shop.product WHERE id = ${productId} FOR UPDATE`;
    if (!p) throw new CatalogError("Product not found", "not_found");

    if (rule) {
      const { stepCm, minCm, maxCm } = rule;
      if (
        !Number.isInteger(stepCm) || stepCm <= 0 || minCm < stepCm || maxCm < minCm ||
        minCm % stepCm !== 0 || maxCm % stepCm !== 0
      ) {
        throw new CatalogError("Invalid length rule", "invalid_length_rule");
      }
      const prices = await tx<{ price_cents: number; compare_at_price_cents: number | null }[]>`
        SELECT price_cents, compare_at_price_cents FROM shop.product_variant WHERE product_id = ${productId}`;
      const splits = (c: number | null) => c == null || stepPriceCents(c, stepCm) != null;
      if (!prices.every((v) => splits(v.price_cents) && splits(v.compare_at_price_cents))) {
        throw new CatalogError("Price does not split into steps", "price_not_divisible");
      }
    }

    const oldStep = p.length_step_cm;
    const newStep = rule?.stepCm ?? null;
    if (oldStep !== newStep) {
      const variants = await tx<{ id: string; stock_quantity: number }[]>`
        SELECT id, stock_quantity FROM shop.product_variant WHERE product_id = ${productId} FOR UPDATE`;
      for (const v of variants) {
        const next = oldStep != null && newStep != null ? Math.floor((v.stock_quantity * oldStep) / newStep) : 0;
        if (next === v.stock_quantity) continue;
        await tx`UPDATE shop.product_variant SET stock_quantity = ${next} WHERE id = ${v.id}`;
        await tx`
          INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id, note)
          VALUES (${v.id}, ${next - v.stock_quantity}, 'correction', ${adminUserId}, 'Αλλαγή μονάδας πώλησης')`;
      }
      await tx`
        DELETE FROM shop.cart_item i USING shop.cart c, shop.product_variant v
         WHERE c.id = i.cart_id AND c.status = 'active'
           AND v.id = i.variant_id AND v.product_id = ${productId}`;
    }

    await tx`
      UPDATE shop.product SET
        length_step_cm = ${rule?.stepCm ?? null},
        length_min_cm = ${rule?.minCm ?? null},
        length_max_cm = ${rule?.maxCm ?? null}
      WHERE id = ${productId}`;
  });
}

/** The product's step in cm when it's sold by length, else null. */
export async function getLengthStepCm(productId: string): Promise<number | null> {
  const [row] = await sql<{ length_step_cm: number | null }[]>`
    SELECT length_step_cm FROM shop.product WHERE id = ${productId}`;
  return row?.length_step_cm ?? null;
}

/** The product picker's rows for already chosen slugs, in no particular order. */
export async function getProductPickerRows(
  slugs: string[]
): Promise<{ slug: string; title: string; categoryName: string | null }[]> {
  return sql<{ slug: string; title: string; categoryName: string | null }[]>`
    SELECT p.slug, p.title, c.name AS "categoryName"
      FROM shop.product p
      LEFT JOIN shop.category c ON c.id = p.category_id
     WHERE p.slug = ANY(${slugs})`;
}

export async function deleteVariant(productId: string, variantId: string): Promise<void> {
  const [{ count }] = await sql<{ count: number }[]>`
    SELECT COUNT(*)::int AS count FROM shop.product_variant WHERE product_id = ${productId}`;
  // Refusing here rather than cascading: a product with zero variants has no
  // price and no stock, so it would silently vanish from the storefront.
  if (count <= 1) throw new CatalogError("Cannot delete the only variant", "last_variant");
  await sql`DELETE FROM shop.product_variant WHERE id = ${variantId} AND product_id = ${productId}`;
}

/**
 * The code the "new product" form pre-fills: one past the highest all-digit
 * SKU, as 5 digits (00013). Only a suggestion — a supplier code typed over
 * it is kept as is, and codes that aren't all digits are simply skipped
 * here. Two admins creating products at the same moment can be offered the
 * same number; product_variant_sku_key rejects the second save with the
 * normal "SKU already in use" message.
 */
export async function suggestNextSku(): Promise<string> {
  const [{ next }] = await sql<{ next: string }[]>`
    SELECT (COALESCE(MAX(sku::bigint), 0) + 1)::text AS next
      FROM shop.product_variant
     WHERE sku ~ '^[0-9]{1,15}$'`;
  return next.padStart(5, "0");
}

/** Adjusts stock and records why. Every stock change goes through here. */
export async function adjustStock(
  variantId: string,
  newQuantity: number,
  adminUserId: string,
  reason: "manual" | "correction" = "manual",
  note?: string
): Promise<void> {
  await transaction(async (tx) => {
    const [v] = await tx<{ stock_quantity: number }[]>`
      SELECT stock_quantity FROM shop.product_variant WHERE id = ${variantId} FOR UPDATE`;
    if (!v) throw new CatalogError("Variant not found", "not_found");
    const delta = newQuantity - v.stock_quantity;
    if (delta === 0) return;

    await tx`UPDATE shop.product_variant SET stock_quantity = ${newQuantity} WHERE id = ${variantId}`;
    await tx`
      INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id, note)
      VALUES (${variantId}, ${delta}, ${reason}, ${adminUserId}, ${note ?? null})`;
  });
}

/**
 * The inventory screen's −/+ buttons. Takes a CHANGE, not a target number,
 * on purpose: the browser only knows the stock as of its last answer, so
 * "set it to 13" from two quick clicks (or two admins) could overwrite a
 * change it never saw. Adding under the row lock can't lose one.
 *
 * Never goes below zero (shop.product_variant has a CHECK for that, and
 * backorders are off store-wide) — a −1 on 0 simply changes nothing. Returns
 * the stock after the change so the screen can show the real number.
 */
export async function changeStockBy(variantId: string, delta: number, adminUserId: string): Promise<number> {
  return transaction(async (tx) => {
    const [v] = await tx<{ stock_quantity: number }[]>`
      SELECT stock_quantity FROM shop.product_variant WHERE id = ${variantId} FOR UPDATE`;
    if (!v) throw new CatalogError("Variant not found", "not_found");
    const next = Math.max(0, v.stock_quantity + delta);
    const applied = next - v.stock_quantity;
    if (applied === 0) return next;

    await tx`UPDATE shop.product_variant SET stock_quantity = ${next} WHERE id = ${variantId}`;
    await tx`
      INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id)
      VALUES (${variantId}, ${applied}, 'manual', ${adminUserId})`;
    return next;
  });
}

// ---------------------------------------------------------------------------
// Quick edit — the product list's inline name / price / stock / status
// ---------------------------------------------------------------------------

/**
 * Renames a product from the list. The slug is deliberately left alone: it
 * is the product's URL, and a quick typo fix must never move a page Google
 * already indexed (the full editor is where a slug is changed on purpose).
 */
export async function quickRenameProduct(productId: string, title: string): Promise<{ slug: string }> {
  const [row] = await sql<{ slug: string }[]>`
    UPDATE shop.product SET title = ${title} WHERE id = ${productId} RETURNING slug`;
  if (!row) throw new CatalogError("Product not found", "not_found");
  return row;
}

export async function quickSetActive(productId: string, isActive: boolean): Promise<{ slug: string }> {
  const [row] = await sql<{ slug: string }[]>`
    UPDATE shop.product SET is_active = ${isActive} WHERE id = ${productId} RETURNING slug`;
  if (!row) throw new CatalogError("Product not found", "not_found");
  return row;
}

/**
 * Sets a one-variant product's price from the list, under the same rules the
 * variant editor applies (saveVariantAction): a sale's original price must
 * stay above the new price, and a price per metre must split into whole-cent
 * steps. Several variants have several prices — those are edited in the
 * product editor, where each one is visible.
 */
export async function quickSetPrice(productId: string, priceCents: number): Promise<{ slug: string }> {
  return transaction(async (tx) => {
    const variants = await tx<{
      id: string; compare_at_price_cents: number | null; slug: string; length_step_cm: number | null;
    }[]>`
      SELECT v.id, v.compare_at_price_cents, p.slug, p.length_step_cm
        FROM shop.product_variant v JOIN shop.product p ON p.id = v.product_id
       WHERE v.product_id = ${productId} FOR UPDATE OF v`;
    if (variants.length === 0) throw new CatalogError("Product not found", "not_found");
    if (variants.length > 1) throw new CatalogError("Several variants", "multiple_variants");
    const [v] = variants;
    if (v.compare_at_price_cents != null && v.compare_at_price_cents <= priceCents) {
      throw new CatalogError("Original price not above the new price", "compare_at_not_above");
    }
    if (v.length_step_cm != null && stepPriceCents(priceCents, v.length_step_cm) == null) {
      throw new CatalogError("Price does not split into steps", "price_not_divisible");
    }
    await tx`UPDATE shop.product_variant SET price_cents = ${priceCents} WHERE id = ${v.id}`;
    return { slug: v.slug };
  });
}

/**
 * Sets a one-variant product's stock from the list. `expected` is the number
 * the list showed: if a sale (or another tab) changed it since, nothing is
 * written — overwriting a number the owner never saw is how sold stock gets
 * silently "un-sold" (the same reason saveVariant takes stockBefore). Stored
 * units: steps for a product sold by length. Recorded in the stock history.
 */
export async function quickSetStock(
  productId: string,
  quantity: number,
  expected: number,
  adminUserId: string
): Promise<{ slug: string; wasOutOfStock: boolean }> {
  return transaction(async (tx) => {
    const variants = await tx<{ id: string; stock_quantity: number; slug: string }[]>`
      SELECT v.id, v.stock_quantity, p.slug
        FROM shop.product_variant v JOIN shop.product p ON p.id = v.product_id
       WHERE v.product_id = ${productId} FOR UPDATE OF v`;
    if (variants.length === 0) throw new CatalogError("Product not found", "not_found");
    if (variants.length > 1) throw new CatalogError("Several variants", "multiple_variants");
    const [v] = variants;
    if (v.stock_quantity !== expected) throw new CatalogError("Stock changed meanwhile", "stale_stock");
    if (quantity !== v.stock_quantity) {
      await tx`UPDATE shop.product_variant SET stock_quantity = ${quantity} WHERE id = ${v.id}`;
      await tx`
        INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id)
        VALUES (${v.id}, ${quantity - v.stock_quantity}, 'manual', ${adminUserId})`;
    }
    return { slug: v.slug, wasOutOfStock: v.stock_quantity <= 0 };
  });
}

// ---------------------------------------------------------------------------
// Bulk operations
// ---------------------------------------------------------------------------

export type BulkResult = { affected: number };

export async function bulkSetActive(ids: string[], isActive: boolean): Promise<BulkResult> {
  if (ids.length === 0) return { affected: 0 };
  const res = await sql`UPDATE shop.product SET is_active = ${isActive} WHERE id = ANY(${ids})`;
  return { affected: res.count };
}

export async function bulkSetCategory(ids: string[], categoryId: string | null): Promise<BulkResult> {
  if (ids.length === 0) return { affected: 0 };
  const res = await sql`UPDATE shop.product SET category_id = ${categoryId} WHERE id = ANY(${ids})`;
  return { affected: res.count };
}

export async function bulkAddToCollection(ids: string[], collectionId: string): Promise<BulkResult> {
  if (ids.length === 0) return { affected: 0 };
  const res = await sql`
    INSERT INTO shop.product_collection (product_id, collection_id)
    SELECT unnest(${ids}::uuid[]), ${collectionId}
    ON CONFLICT DO NOTHING`;
  return { affected: res.count };
}

/**
 * Percentage or fixed price change across many variants.
 *
 * GREATEST(..., 0) is not cosmetic: a -150% adjustment would otherwise write
 * a negative price, and the CHECK constraint would abort the whole batch
 * partway through. Clamping keeps a fat-fingered bulk edit recoverable.
 *
 * Sold by length: the price is per metre and must split into whole-cent
 * steps (stepPriceCents) — 10% off 3,00 €/μ is 2,70 €, fine in 0,5 μ steps,
 * but 10% off 2,90 € is 2,61 €, which isn't. Such a product's new price is
 * rounded to the nearest one that splits: a multiple of 100 / gcd(100, step)
 * cents (2 cents for 0,5 μ steps). Rounding, not refusing, so one hose in a
 * batch of 30 doesn't block the other 29.
 */
export async function bulkAdjustPrice(
  ids: string[],
  mode: "percent" | "fixed",
  value: number
): Promise<BulkResult> {
  if (ids.length === 0) return { affected: 0 };
  const raw =
    mode === "percent"
      ? sql`ROUND(v.price_cents * (1 + ${value} / 100.0))`
      : sql`(v.price_cents + ${Math.round(value * 100)})`;
  const res = await sql`
    UPDATE shop.product_variant v
       SET price_cents = GREATEST(
             CASE WHEN p.length_step_cm IS NULL THEN ${raw}
                  ELSE ROUND(${raw} / (100 / gcd(100, p.length_step_cm))::numeric)
                       * (100 / gcd(100, p.length_step_cm))
             END::int, 0)
      FROM shop.product p
     WHERE p.id = v.product_id AND v.product_id = ANY(${ids})`;
  return { affected: res.count };
}

export async function bulkSetStock(ids: string[], quantity: number, adminUserId: string): Promise<BulkResult> {
  if (ids.length === 0) return { affected: 0 };
  return transaction(async (tx) => {
    const variants = await tx<{ id: string; stock_quantity: number }[]>`
      SELECT id, stock_quantity FROM shop.product_variant WHERE product_id = ANY(${ids}) FOR UPDATE`;
    for (const v of variants) {
      if (v.stock_quantity === quantity) continue;
      await tx`UPDATE shop.product_variant SET stock_quantity = ${quantity} WHERE id = ${v.id}`;
      await tx`
        INSERT INTO shop.inventory_movement (variant_id, delta, reason, admin_user_id, note)
        VALUES (${v.id}, ${quantity - v.stock_quantity}, 'manual', ${adminUserId}, 'Bulk stock update')`;
    }
    return { affected: variants.length };
  });
}

/**
 * Deactivate, not delete. A product referenced by an order_item must survive
 * so that order history stays readable — order_item snapshots the title and
 * SKU, but the link is worth keeping. Products with no order history are
 * genuinely deleted.
 */
export async function bulkArchive(ids: string[]): Promise<{ deleted: number; deactivated: number }> {
  if (ids.length === 0) return { deleted: 0, deactivated: 0 };
  return transaction(async (tx) => {
    const referenced = await tx<{ product_id: string }[]>`
      SELECT DISTINCT product_id FROM shop.order_item
       WHERE product_id = ANY(${ids}) AND product_id IS NOT NULL`;
    const keep = referenced.map((r) => r.product_id);
    const removable = ids.filter((id) => !keep.includes(id));

    let deactivated = 0;
    if (keep.length > 0) {
      const res = await tx`UPDATE shop.product SET is_active = false WHERE id = ANY(${keep})`;
      deactivated = res.count;
    }
    let deleted = 0;
    if (removable.length > 0) {
      const res = await tx`DELETE FROM shop.product WHERE id = ANY(${removable})`;
      deleted = res.count;
    }
    return { deleted, deactivated };
  });
}

// ---------------------------------------------------------------------------
// Pickers
// ---------------------------------------------------------------------------

export type CategoryOption = {
  id: string;
  name: string;
  depth: number;
  parentId: string | null;
};

// `parentId` is what lets the product form present Category then Subcategory
// as two dropdowns instead of one indented list â the picker needs to know
// which options belong under which parent, not just how deep they sit.
export async function listCategoryOptions(): Promise<CategoryOption[]> {
  const rows = await sql<
    { id: string; name: string; depth: number; parent_id: string | null }[]
  >`
    WITH RECURSIVE tree AS (
      SELECT id, name, parent_id, 0 AS depth, name AS path
        FROM shop.category WHERE parent_id IS NULL
      UNION ALL
      SELECT c.id, c.name, c.parent_id, t.depth + 1, t.path || ' / ' || c.name
        FROM shop.category c JOIN tree t ON c.parent_id = t.id
    )
    SELECT id, name, depth, parent_id FROM tree ORDER BY path COLLATE "el-GR-x-icu"`;
  return rows.map((r) => ({ id: r.id, name: r.name, depth: r.depth, parentId: r.parent_id }));
}

export async function listCollectionOptions(): Promise<Array<{ id: string; title: string }>> {
  return sql<{ id: string; title: string }[]>`
    SELECT id, title FROM shop.collection ORDER BY title COLLATE "el-GR-x-icu"`;
}

/**
 * Live membership counts for the dynamic collections, for the categories
 * screen. Two cheap COUNT(*) queries in one round trip rather than fetching
 * products and counting them in JS — the dashboard never needs the rows.
 *
 * Uses the same predicates as the storefront listings, so the number shown
 * beside SALES is exactly what /prosfores will render.
 */
export async function countDynamicCollections(): Promise<{ sale: number; newArrivals: number }> {
  const [row] = await sql<{ sale: number; new_arrivals: number }[]>`
    SELECT
      COUNT(*) FILTER (WHERE ${SALE_PREDICATE})::int        AS sale,
      COUNT(*) FILTER (WHERE ${NEW_ARRIVAL_PREDICATE})::int AS new_arrivals
    FROM shop.product p
   WHERE p.is_active`;
  return { sale: row?.sale ?? 0, newArrivals: row?.new_arrivals ?? 0 };
}
