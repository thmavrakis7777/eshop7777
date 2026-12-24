import Link from "@/components/ui/Link";
import type { CategoryNode } from "@/lib/types";
import { publicImageUrl } from "@/lib/storage/urls";
import { WithAvif } from "@/components/ui/AvifSource";

export type ChildCategoryLink = {
  name: string;
  href: string;
  imagePath?: string | null;
  productCount: number;
  /** 'landing' children are a service page, not a listing — see below. */
  pageType?: "products" | "landing";
};

// No basePath parameter: child.canonicalHref is already this child's real,
// complete URL. Concatenating basePath + child.handle was only ever correct
// because every child used to be a primary child of the page being viewed —
// a cross-listed child's real URL can live under a different category
// entirely (wherever its own primary parent puts it).
//
// Empty subcategories are left out once at least one sibling has products:
// a card reading "Μπαταρίες Μπάνιου — 0 προϊόντα" next to real ones only
// advertises what the shop does not have. A category whose children are ALL
// still empty keeps showing them, so its page is not left blank while the
// owner is filling it. Service ('landing') children never count as empty.
export function toChildLinks(children: CategoryNode[]): ChildCategoryLink[] {
  const hasContent = (c: CategoryNode) => c.pageType === "landing" || c.productCount > 0;
  const visible = children.some(hasContent) ? children.filter(hasContent) : children;
  return visible.map((child) => ({
    name: child.name,
    href: child.canonicalHref,
    imagePath: child.imagePath,
    productCount: child.productCount,
    pageType: child.pageType,
  }));
}

/**
 * The "shop by category" picker that sits between a category's H1 and its
 * product grid, listing that category's *direct* children only.
 *
 * One component, two shapes, no client JavaScript: one swipeable row of small
 * photo tiles on phones, so the products start on the first screen instead of
 * below a tall list (2026-12-24), and an image card from `sm:` up. They are the same
 * markup under different flex/grid rules rather than two components behind a
 * media query, so a category can never appear in one and not the other, and
 * nothing has to be measured on the client to decide which to render.
 *
 * The depth limit lives in the data, not here — this renders whatever level
 * it is handed, which is what makes main → sub → sub-sub work without a
 * per-level variant.
 */
export function CategoryChildNav({
  title,
  items,
  variant = "cards",
}: {
  title: string;
  items: ChildCategoryLink[];
  /**
   * "chips" on a filtered listing (offers or any filter): one scrollable row
   * of names, so the filtered products start right under the title instead
   * of below a screen and a half of cards. CategoryRoute hands it the
   * filtered subcategories (filters kept in each href), so the count beside
   * each name is what matches there, not the category's total.
   */
  variant?: "cards" | "chips";
}) {
  if (items.length === 0) return null;

  if (variant === "chips") {
    return (
      <nav aria-labelledby="category-children-heading" className="mt-6">
        <h2 id="category-children-heading" className="sr-only">
          {title}
        </h2>
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {items.map((item) => (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                className="inline-block whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-sm text-ink transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {item.name}
                <span className="ml-1.5 text-xs text-ink-muted tabular-nums">{item.productCount}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    );
  }

  return (
    <nav aria-labelledby="category-children-heading" className="mt-8">
      <h2 id="category-children-heading" className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
        {title}
      </h2>

      {/* Phones: full-bleed (cancels container-shell's 1.25rem) so the last
          tile is cut off by the screen edge and the swipe is obvious.
          `relative` keeps the row from widening the page on phones. */}
      <ul className="scrollbar-hide relative -mx-5 mt-3 flex gap-3 overflow-x-auto px-5 py-1 sm:mx-0 sm:mt-4 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:p-0 lg:grid-cols-3 xl:grid-cols-4">
        {items.map((item, i) => {
          // A 'landing' child is a service the shop performs in person, not
          // a listing. "0 προϊόντα / δες τα προϊόντα" is not merely
          // unhelpful there, it is false — it will always be zero, and there
          // are no products at the other end of the link.
          const isService = item.pageType === "landing";
          return (
          <li key={item.href} className="w-26 shrink-0 sm:w-auto">
            <Link
              href={item.href}
              // `h-full` keeps cards in a row the same height when one name
              // wraps to more lines.
              className="group flex h-full flex-col rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:overflow-hidden sm:border sm:border-border sm:hover:border-accent"
            >
              <CategoryThumb name={item.name} imagePath={item.imagePath} lazy={i >= 4} />

              <span className="flex min-w-0 flex-1 flex-col pt-2 text-center sm:p-4 sm:text-left">
                {/* Wraps rather than truncates: a clipped Greek category
                    name is unreadable, and two lines cost less than a name
                    the shopper cannot identify. */}
                <span className="text-xs font-medium leading-4 text-ink break-words sm:text-sm sm:leading-5 group-hover:text-accent">{item.name}</span>
                <span className={`mt-0.5 text-xs text-ink-muted tabular-nums ${isService ? "" : "hidden sm:block"}`}>
                  {isService
                    ? "Υπηρεσία καταστήματος"
                    : item.productCount === 1
                      ? "1 προϊόν"
                      : `${item.productCount} προϊόντα`}
                </span>
                <span className="mt-3 hidden text-xs font-medium text-accent sm:block">
                  {isService ? "Μάθετε περισσότερα" : "Δείτε τα προϊόντα"} <span aria-hidden="true">→</span>
                </span>
              </span>
            </Link>
          </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * The card's image, or a typographic stand-in. No category in the shop has
 * an image yet (the field is admin-editable, see CategoryManager), so the
 * fallback is the case that actually renders today — it has to look
 * deliberate rather than broken.
 */
function CategoryThumb({ name, imagePath, lazy }: { name: string; imagePath?: string | null; lazy: boolean }) {
  // imagePath is a bucket-relative path, not a URL (see lib/storage/urls) —
  // rendering it straight into src 404s for every uploaded image and only
  // ever worked by accident for a pasted external http(s) URL.
  const imageUrl = publicImageUrl(imagePath);
  if (imageUrl) {
    return (
      <WithAvif src={imageUrl}>
        {/* eslint-disable-next-line @next/next/no-img-element -- admin-entered path or remote URL, not a known-dimension local asset; same call as CategoryLandingView's hero. */}
        <img
          src={imageUrl}
          alt=""
          loading={lazy ? "lazy" : undefined}
          className="aspect-square w-full rounded-md bg-surface object-cover sm:aspect-[4/3] sm:rounded-none"
        />
      </WithAvif>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="grid aspect-square w-full place-items-center rounded-md bg-surface font-display text-4xl text-ink/15 sm:aspect-[4/3] sm:rounded-none"
    >
      {name.trim().charAt(0)}
    </span>
  );
}
