import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { STOREFRONT_DATA_REVALIDATE } from "@/lib/cache-lifetime";
import { sql } from "@/lib/db/client";
import { isEmptyListing } from "@/lib/category-visibility";
import { categoryListingUrl } from "@/lib/filtered-url";
import type { Category, CategoryNode, FaqItem, MenuCategory, MenuNavCategory, NavCategory } from "@/lib/types";

// Invalidated by category/collection admin saves (taxonomy-actions.ts).
export const CATEGORY_CACHE_TAG = "categories";

type CategoryPromoRow = {
  category_id: string;
  image_path: string | null;
  title: string | null;
  description: string | null;
  button_text: string | null;
  destination_type: "all_products" | "sale";
};

// Only enabled panels — a disabled/never-configured category is meant to
// read as "no promo" everywhere downstream, not as a promo with blank
// fields. Cached the same way as the category rows themselves (lib/cache-lifetime,
// invalidated by CATEGORY_CACHE_TAG) since a dashboard save touches both.
//
// Returns a plain array, not a Map: unstable_cache round-trips its return
// value through JSON, which silently turns a Map into `{}` — confirmed live
// (a real `next build` TypeError, `.get is not a function`) rather than
// assumed. The Map is built after the cached call returns instead.
async function fetchEnabledCategoryPromos(): Promise<CategoryPromoRow[]> {
  return sql<CategoryPromoRow[]>`
    SELECT category_id, image_path, title, description, button_text, destination_type
      FROM shop.category_promo
     WHERE enabled`;
}

const getCachedCategoryPromos = unstable_cache(fetchEnabledCategoryPromos, ["category-promos"], {
  revalidate: STOREFRONT_DATA_REVALIDATE,
  tags: [CATEGORY_CACHE_TAG],
});

type SecondaryParentEdge = { category_id: string; parent_category_id: string };

// The whole edge table in one query — at this scale (a handful of
// cross-listed categories) cheaper than resolving them one at a time per
// node while assembling the tree, and the tree assembly below needs the
// full set anyway to attach each edge's category under its extra parent.
async function fetchSecondaryParentEdges(): Promise<SecondaryParentEdge[]> {
  return sql<SecondaryParentEdge[]>`
    SELECT category_id, parent_category_id FROM shop.category_secondary_parent`;
}

const getCachedSecondaryParentEdges = unstable_cache(fetchSecondaryParentEdges, ["category-secondary-parents"], {
  revalidate: STOREFRONT_DATA_REVALIDATE,
  tags: [CATEGORY_CACHE_TAG],
});

// Default text when a category has never had this row configured, or left
// button_text blank — a plain, honest label rather than interpolating the
// category name into a fixed phrase (the name is already the heading right
// above this link in the drawer).
const DEFAULT_VIEW_ALL_TEXT = "Δείτε Όλα τα Προϊόντα της Κατηγορίας";

type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  parent_slug: string | null;
  sort_order: number;
  page_type: string;
  image_path: string | null;
  faq: FaqItem[] | null;
  view_all_enabled: boolean;
  view_all_button_text: string | null;
  view_all_position: string;
};

// The tree query additionally carries each category's subtree product count;
// the single-row lookups below have no use for it and don't pay for it.
type CategoryTreeRow = CategoryRow & { product_count: number };

function toCategory(r: CategoryRow): Category {
  return {
    id: r.id,
    name: r.name,
    handle: r.slug,
    parentHandle: r.parent_slug ?? undefined,
    description: r.description ?? undefined,
    pageType: r.page_type === "landing" ? "landing" : "products",
    imagePath: r.image_path,
    faq: r.faq,
    mobileViewAllButton: {
      enabled: r.view_all_enabled,
      text: r.view_all_button_text || DEFAULT_VIEW_ALL_TEXT,
      position: r.view_all_position === "top" ? "top" : "bottom",
    },
  };
}

// One query for the whole tree, at every depth. The nav needs every category
// anyway, and at this size (~32 rows) fetching the lot once beats a query per
// level — which is what makes three-level navigation free rather than three
// times the cost. page_type/image_path/faq ride along on every row —
// negligible payload at this scale, and keeping one shared query/mapper for
// the whole module beats a second bespoke query just for the couple of routes
// that read them.
//
// `product_count` is each category's own products plus every active
// descendant's, computed in the same round trip by the `sub` CTE pairing each
// category with its subtree. That is exactly the set its listing page renders
// (getProductsByCategorySlug walks the same subtree), so a count shown next to
// a child link can never promise more products than clicking it delivers.
async function fetchAllCategories(): Promise<CategoryTreeRow[]> {
  return sql<CategoryTreeRow[]>`
    WITH RECURSIVE sub AS (
      SELECT c.id AS root_id, c.id FROM shop.category c WHERE c.is_active
      UNION ALL
      -- Postgres only allows a recursive CTE's self-reference (sub) to
      -- appear exactly once in the recursive term, so the real parent_id
      -- chain and shop.category_secondary_parent's cross-listing edges are
      -- combined into one "edges" relation first and joined to sub once —
      -- see getProductsByCategorySlug in lib/db/catalog.ts for the same
      -- technique and the full reasoning (confirmed live: two separate
      -- UNION ALL arms each joining sub fails even parenthesized). A
      -- cross-listed category's products count toward every parent it's
      -- listed under, matching what that category's own listing page shows.
      SELECT s.root_id, c.id
        FROM sub s
        JOIN (
          SELECT id, parent_id AS parent FROM shop.category WHERE is_active
          UNION ALL
          SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
        ) edges ON edges.parent = s.id
        JOIN shop.category c ON c.id = edges.id AND c.is_active
    ),
    -- Every category page a product is filed on: its own category plus the
    -- extra ones (shop.product_extra_category, 0057).
    placed AS (
      SELECT id AS product_id, category_id FROM shop.product WHERE category_id IS NOT NULL
      UNION
      SELECT product_id, category_id FROM shop.product_extra_category
    ),
    counts AS (
      SELECT s.root_id, COUNT(DISTINCT p.id)::int AS n
        FROM sub s
        JOIN placed pl ON pl.category_id = s.id
        JOIN shop.product p ON p.id = pl.product_id AND p.is_active
       GROUP BY s.root_id
    )
    SELECT c.id, c.slug, c.name, c.description, c.sort_order,
           c.page_type, c.image_path, c.faq, p.slug AS parent_slug,
           COALESCE(cnt.n, 0) AS product_count,
           COALESCE(vab.enabled, true) AS view_all_enabled,
           vab.button_text AS view_all_button_text,
           COALESCE(vab.position, 'bottom') AS view_all_position
      FROM shop.category c
      LEFT JOIN shop.category p ON p.id = c.parent_id
      LEFT JOIN counts cnt ON cnt.root_id = c.id
      LEFT JOIN shop.category_view_all_button vab ON vab.category_id = c.id
     WHERE c.is_active
     ORDER BY c.sort_order, c.name COLLATE "el-GR-x-icu"`;
}

// Every page renders this (root layout's Header + mega menu), and the
// homepage calls it a second time independently (page.tsx's own category
// tiles) — both uncached before this fix, so a single request could fire
// the same query twice and every request re-ran it regardless. `cache()`
// dedupes the two same-request calls; `unstable_cache` dedupes across
// requests for CATEGORY_CACHE_TAG's revalidate window, invalidated
// precisely by admin category/collection saves rather than waiting it out.
//
// The flat rows are what's cached, not the assembled tree: every consumer
// (nav, breadcrumbs, child pickers, sitemap) wants a different shape of the
// same 32 rows, and re-linking them in memory is far cheaper than caching
// several derived shapes or re-querying per shape.
const getCachedCategoryRows = unstable_cache(fetchAllCategories, ["category-rows"], {
  revalidate: STOREFRONT_DATA_REVALIDATE,
  tags: [CATEGORY_CACHE_TAG],
});

/**
 * The active category forest, linked up to arbitrary depth, built once per
 * request from the single cached query.
 *
 * Branches are assembled by walking down from the roots rather than by
 * attaching every row to whatever parent slug it names. The difference
 * matters: a category whose parent has been deactivated is filtered out of
 * the rows, and a parent-first walk drops its descendants too, so hiding a
 * category hides its whole branch. Attaching by parent slug would instead
 * promote the orphan into a top-level category the owner never created.
 */
const getCategoryTree = cache(async (): Promise<CategoryNode[]> => {
  const [rows, secondaryEdges] = await Promise.all([getCachedCategoryRows(), getCachedSecondaryParentEdges()]);

  const nodes = new Map<string, CategoryNode>();
  const nodesById = new Map<string, CategoryNode>();
  const childSlugs = new Map<string, string[]>();
  for (const r of rows) {
    // canonicalHref/displayChildren are filled in below, once the primary
    // tree (and therefore every node's real ancestor chain) is known —
    // never left at this placeholder value by the time a caller sees them.
    const node: CategoryNode = { ...toCategory(r), children: [], productCount: r.product_count, canonicalHref: "", displayChildren: [] };
    nodes.set(r.slug, node);
    nodesById.set(r.id, node);
    if (r.parent_slug) {
      const siblings = childSlugs.get(r.parent_slug);
      if (siblings) siblings.push(r.slug);
      else childSlugs.set(r.parent_slug, [r.slug]);
    }
  }

  // Rows arrive already ordered by sort_order, so pushing children in row
  // order is what makes the dashboard's ordering hold at every level.
  const roots = rows.filter((r) => !r.parent_slug).map((r) => nodes.get(r.slug)!);
  for (const root of roots) root.canonicalHref = `/${root.handle}`;

  const queue = [...roots];
  while (queue.length > 0) {
    const node = queue.shift()!;
    node.children = (childSlugs.get(node.handle) ?? []).map((slug) => nodes.get(slug)!);
    for (const child of node.children) child.canonicalHref = `${node.canonicalHref}/${child.handle}`;
    queue.push(...node.children);
  }

  // displayChildren starts as a copy (not the same array reference) of the
  // canonical children — appending cross-listed entries to it must never
  // mutate `children` itself, since that field is the sitemap/routing
  // source of truth and must stay exactly the parent_id tree.
  for (const node of nodesById.values()) node.displayChildren = [...node.children];

  // Attach each cross-listed category under every extra parent it's
  // configured for. Both sides only resolve if the row is still active
  // (nodesById is built from the already-is_active-filtered rows above), so
  // a deactivated category on either end of the relationship simply doesn't
  // appear — the same rule the primary tree already applies.
  for (const edge of secondaryEdges) {
    const child = nodesById.get(edge.category_id);
    const parent = nodesById.get(edge.parent_category_id);
    if (child && parent) parent.displayChildren.push(child);
  }

  return roots;
});

export const getNavCategories = cache(async (): Promise<NavCategory[]> => {
  const [roots, promoRows] = await Promise.all([getCategoryTree(), getCachedCategoryPromos()]);
  const promos = new Map(promoRows.map((r) => [r.category_id, r]));
  return roots.map((root): NavCategory => {
    const p = promos.get(root.id);
    if (!p) return { ...root, promo: undefined };
    return {
      ...root,
      promo: {
        imagePath: p.image_path,
        title: p.title,
        description: p.description,
        buttonText: p.button_text || "Δείτε τα προϊόντα",
        href:
          p.destination_type === "sale"
            ? categoryListingUrl(categoryPathHref([], root), "sale=1")
            : categoryPathHref([], root),
      },
    };
  });
});

/**
 * The nav tree cut down to what Header and MobileMenu read (see MenuCategory
 * in lib/types.ts for why). Pure mapping of getNavCategories()' result, so
 * it costs no extra query.
 *
 * Memoized by id: a cross-listed category appears in several
 * `displayChildren` arrays as the *same* node, and nothing in the data
 * stops a secondary-parent edge from pointing back up its own ancestor
 * chain — mapping each node once (and registering it before recursing)
 * keeps that shared, and makes such a cycle end instead of recursing
 * forever.
 */
export function toMenuCategories(roots: NavCategory[]): MenuNavCategory[] {
  const rootIds = new Set(roots.map((root) => root.id));
  const mapped = new Map<string, MenuCategory>();
  const toMenu = (node: CategoryNode): MenuCategory => {
    const existing = mapped.get(node.id);
    if (existing) return existing;
    const menu: MenuCategory = {
      name: node.name,
      handle: node.handle,
      canonicalHref: node.canonicalHref,
      mobileViewAllButton: node.mobileViewAllButton,
      displayChildren: [],
      // Left out when empty, and for main categories (they show a line icon
      // in the drawer): this tree ships in every page's payload.
      ...(!rootIds.has(node.id) && node.imagePath ? { imagePath: node.imagePath } : {}),
    };
    mapped.set(node.id, menu);
    menu.displayChildren = node.displayChildren.map(toMenu);
    return menu;
  };
  return roots.map((root) => ({ ...toMenu(root), promo: root.promo }));
}

/**
 * A category located by its full URL path, with everything a category page
 * needs to render: the ancestors for the breadcrumb and the direct children
 * for the "shop by category" picker.
 */
export type CategoryPath = {
  category: CategoryNode;
  /** Outermost first; empty for a top-level category. */
  ancestors: CategoryNode[];
  /** Direct children only — never the whole subtree (see the child picker). */
  children: CategoryNode[];
};

/**
 * Resolves ["kouzina", "mageirika-skeyi", "tigania"] to that category, at any
 * depth, from the one cached tree.
 *
 * Each segment must be a direct child of the one before it, so a category is
 * reachable at exactly one URL: /banio/tigania 404s instead of rendering pans
 * under bathroom, and /kouzina/tigania stops working the moment pans move
 * under cookware. That is what keeps the canonical URL honest — there is no
 * second path to the same page for a crawler to find.
 */
export async function getCategoryPath(segments: string[]): Promise<CategoryPath | undefined> {
  let level = await getCategoryTree();
  const chain: CategoryNode[] = [];

  for (const segment of segments) {
    const match = level.find((c) => c.handle === segment);
    if (!match) return undefined;
    chain.push(match);
    level = match.children;
  }

  const category = chain.at(-1);
  if (!category) return undefined;
  return { category, ancestors: chain.slice(0, -1), children: category.children };
}

/**
 * The chain from a root down to `handle`, inclusive — outermost first.
 *
 * What anything outside the category routes needs in order to link *to* a
 * category: the product page can't build a working URL from the category's
 * immediate parent alone, because a third-level category's URL contains its
 * grandparent too. Reads the same per-request tree the nav already loaded,
 * so it costs no query at all.
 */
export async function getCategoryTrail(handle: string): Promise<CategoryNode[] | undefined> {
  const find = (nodes: CategoryNode[], chain: CategoryNode[]): CategoryNode[] | undefined => {
    for (const node of nodes) {
      const next = [...chain, node];
      if (node.handle === handle) return next;
      const deeper = find(node.children, next);
      if (deeper) return deeper;
    }
    return undefined;
  };
  return find(await getCategoryTree(), []);
}

/**
 * Ids of the categories kept out of search results right now (isEmptyListing)
 * — the admin category list labels them, so the owner can see which pages
 * Google is told to skip and why. Reads the same cached tree the storefront
 * renders from, so the label and the page's real robots tag can't disagree.
 */
export async function getEmptyListingCategoryIds(): Promise<string[]> {
  const ids: string[] = [];
  const walk = (nodes: CategoryNode[]) => {
    for (const node of nodes) {
      if (isEmptyListing(node)) ids.push(node.id);
      walk(node.children);
    }
  };
  walk(await getCategoryTree());
  return ids;
}

/**
 * When each active category's page last changed in a way a crawler should
 * care about — the sitemap's <lastmod>. The latest of:
 *
 * - the category's own content_updated_at (name, URL, description, image,
 *   FAQ…; migration 0035 — deliberately not updated_at, which also moves on a
 *   reorder or a save that changed nothing),
 * - its direct children's content_updated_at, since the page lists them by
 *   name and link,
 * - its SEO row's content_updated_at (title, meta description, robots…),
 * - the newest updated_at of any product in it or below it, active or not —
 *   adding, editing or deactivating a product changes what the listing
 *   shows. Every write to shop.product is an admin action; price and photo
 *   edits reach it too (migration 0039), a sale doesn't (stock lives on
 *   product_variant and isn't one of the touched columns).
 *
 * All of it comes from the database, so a deployment never moves a date.
 * Not cached: only the sitemap reads it, a few times a day.
 */
export async function getCategoryLastModified(): Promise<Map<string, Date>> {
  const rows = await sql<{ id: string; last_modified: Date }[]>`
    WITH RECURSIVE sub AS (
      SELECT c.id AS root_id, c.id FROM shop.category c WHERE c.is_active
      UNION ALL
      -- Same subtree walk as fetchAllCategories (parent_id plus cross-listing
      -- edges, joined to sub once — see the comment there for why).
      SELECT s.root_id, c.id
        FROM sub s
        JOIN (
          SELECT id, parent_id AS parent FROM shop.category WHERE is_active
          UNION ALL
          SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
        ) edges ON edges.parent = s.id
        JOIN shop.category c ON c.id = edges.id AND c.is_active
    ),
    -- Every category page a product is filed on: its own category plus the
    -- extra ones (shop.product_extra_category, 0057).
    placed AS (
      SELECT id AS product_id, category_id FROM shop.product WHERE category_id IS NOT NULL
      UNION
      SELECT product_id, category_id FROM shop.product_extra_category
    ),
    product_changes AS (
      SELECT s.root_id, MAX(p.updated_at) AS at
        FROM sub s
        JOIN placed pl ON pl.category_id = s.id
        JOIN shop.product p ON p.id = pl.product_id
       GROUP BY s.root_id
    ),
    child_changes AS (
      SELECT parent_id AS id, MAX(content_updated_at) AS at
        FROM shop.category
       WHERE parent_id IS NOT NULL
       GROUP BY parent_id
    )
    SELECT c.id,
           GREATEST(c.content_updated_at, ch.at, seo.content_updated_at, pc.at) AS last_modified
      FROM shop.category c
      LEFT JOIN child_changes ch ON ch.id = c.id
      LEFT JOIN shop.seo_meta seo ON seo.resource_type = 'category' AND seo.resource_id = c.id::text
      LEFT JOIN product_changes pc ON pc.root_id = c.id
     WHERE c.is_active`;
  return new Map(rows.map((r) => [r.id, r.last_modified]));
}

/**
 * Categories the owner set to noindex in their SEO editor — the sitemap
 * leaves them out, as it does empty ones. One query for all of them, rather
 * than a getSeoOverride lookup per category.
 */
export async function getNoindexCategoryIds(): Promise<Set<string>> {
  const rows = await sql<{ resource_id: string }[]>`
    SELECT resource_id FROM shop.seo_meta
     WHERE resource_type = 'category' AND robots = 'noindex'`;
  return new Set(rows.map((r) => r.resource_id));
}

/**
 * Every category page that lists at least one of these products: each
 * product's own category and everything above it, along both the parent_id
 * tree and the cross-listing edges (a listing shows its whole subtree over
 * the same combined edges, lib/db/catalog.ts). Used after an order so the
 * category grids show the new stock at once instead of after the cached
 * page's lifetime. Live query on purpose: it runs once per order, never on a
 * page view.
 */
export async function getListingPathsForProducts(productSlugs: string[]): Promise<string[]> {
  if (productSlugs.length === 0) return [];
  const rows = await sql<{ id: string }[]>`
    WITH RECURSIVE up AS (
      -- Its own category and the extra ones it is listed in (0057).
      SELECT start.id
        FROM shop.product p
        CROSS JOIN LATERAL (
          SELECT p.category_id AS id
          UNION ALL
          SELECT category_id FROM shop.product_extra_category WHERE product_id = p.id
        ) start
       WHERE p.slug = ANY(${productSlugs}) AND start.id IS NOT NULL
      UNION
      SELECT e.parent
        FROM up
        JOIN (
          SELECT id, parent_id AS parent FROM shop.category
          UNION ALL
          SELECT category_id AS id, parent_category_id AS parent FROM shop.category_secondary_parent
        ) e ON e.id = up.id
       WHERE e.parent IS NOT NULL
    )
    SELECT id FROM up`;
  const ids = new Set(rows.map((r) => r.id));
  const paths: string[] = [];
  const walk = (nodes: CategoryNode[]) => {
    for (const node of nodes) {
      if (ids.has(node.id)) paths.push(node.canonicalHref);
      walk(node.children);
    }
  };
  walk(await getCategoryTree());
  return paths;
}

/** The canonical path for a category, given its ancestor chain. */
export function categoryPathHref(ancestors: Pick<Category, "handle">[], category: Pick<Category, "handle">): string {
  return `/${[...ancestors, category].map((c) => c.handle).join("/")}`;
}

// Four single-row/id lookups used to live here and are all gone, replaced by
// the cached tree above — which answers the same questions to any depth, and
// without a query, since the layout has already loaded it for the nav:
//
//   getCategoryByHandle, getCategoryWithParentByHandle — resolved a category
//     and (for the PDP breadcrumb) its immediate parent. getCategoryTrail
//     gives the whole ancestor chain instead, which is what a three-segment
//     URL actually needs.
//   getCategoryIdByHandle, getCategoryIdsForHandle — resolved a category id
//     and its subtree's ids. Removed in the 2026-08-19 audit with zero
//     callers left: product listing does the subtree walk inside
//     getProductsByCategorySlug's own recursive CTE, in the same query,
//     rather than resolving ids first and passing them back in (which is what
//     the Medusa version had to do, and why it only ever handled one level of
//     nesting).
//
// If you need a single category by handle, use getCategoryPath/getCategoryTrail
// rather than reintroducing a per-lookup query.
