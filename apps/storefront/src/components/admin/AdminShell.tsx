"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AdminQuickSearch, type QuickScreen } from "@/components/admin/AdminQuickSearch";
import { SearchIcon } from "@/components/ui/Icons";

/**
 * The admin chrome: a fixed sidebar on desktop, a slide-over on small screens.
 *
 * Desktop-first by intent — this is where the store is actually run — but the
 * whole thing stays usable on a tablet or phone, because "check today's
 * orders from the shop floor" is a real workflow.
 *
 * Client Component only because it tracks the active route and the mobile
 * drawer's open state. Every page rendered inside it stays a Server Component.
 */

export type NavItem = { label: string; href: string; exact?: boolean };
export type NavGroup = { title: string; items: NavItem[] };

// Sections exist only where the store has something behind them. A "Marketing"
// area with nothing in it would be worse than no area at all — wishlist counts
// live on the product page and marketing consent lives on the customer record,
// where each is actually actionable.
export const NAV: NavGroup[] = [
  { title: "", items: [{ label: "Πίνακας ελέγχου", href: "/admin", exact: true }] },
  {
    title: "Κατάλογος",
    items: [
      { label: "Προϊόντα", href: "/admin/products" },
      { label: "Σειρά Best Sellers", href: "/admin/best-sellers" },
      { label: "Κατηγορίες", href: "/admin/categories" },
      { label: "Συλλογές", href: "/admin/collections" },
      { label: "Απόθεμα", href: "/admin/inventory" },
    ],
  },
  {
    title: "Πωλήσεις",
    items: [
      { label: "Παραγγελίες", href: "/admin/orders" },
      { label: "Πελάτες", href: "/admin/customers" },
      { label: "Εκπτώσεις", href: "/admin/discounts" },
      { label: "Στατιστικά", href: "/admin/insights" },
    ],
  },
  {
    title: "Κατάστημα",
    items: [
      { label: "Αρχική σελίδα", href: "/admin/content/homepage" },
      { label: "Πλοήγηση", href: "/admin/content/navigation" },
      { label: "Header & Footer", href: "/admin/content/layout" },
      { label: "Σελίδες", href: "/admin/content/pages" },
      // Its own entry rather than a child of "Σελίδες": that screen edits a
      // fixed set of eleven static pages, while this is a growing article
      // system with its own categories, dates and images.
      { label: "Journal", href: "/admin/journal" },
      { label: "Πολυμέσα", href: "/admin/content/media" },
      { label: "SEO", href: "/admin/content/seo" },
    ],
  },
  { title: "Ρυθμίσεις", items: [{ label: "Ρυθμίσεις", href: "/admin/settings" }] },
];

// The quick search also finds screens that have no sidebar entry of their
// own, and any screen by what is done there.
const SCREENS: QuickScreen[] = [
  ...NAV.flatMap((g) => g.items).map((item) => ({
    ...item,
    words: {
      "/admin/discounts": "κουπόνια κωδικοί",
      "/admin/insights": "τι ψάχνουν αναζητήσεις δεδομένα",
      "/admin/content/layout": "μπάρα ανακοίνωσης υποσέλιδο κεφαλίδα τηλέφωνο",
      "/admin/content/navigation": "μενού",
      "/admin/content/media": "εικόνες φωτογραφίες",
      "/admin/content/pages": "όροι επιστροφές faq επικοινωνία",
      "/admin/journal": "άρθρα οδηγοί blog",
      "/admin/inventory": "στοκ stock",
    }[item.href],
  })),
  { label: "Νέο προϊόν", href: "/admin/products/new", words: "προσθήκη" },
  { label: "Κατηγορίες Journal", href: "/admin/journal/categories" },
  { label: "Ρυθμίσεις: Email", href: "/admin/settings/email" },
  { label: "Ρυθμίσεις: Αποστολές", href: "/admin/settings/shipping", words: "μεταφορικά παράδοση παραλαβή" },
  { label: "Ρυθμίσεις: Πληρωμές", href: "/admin/settings/payments", words: "αντικαταβολή κατάθεση κάρτα" },
  { label: "Ρυθμίσεις: Αναζήτηση", href: "/admin/settings/search", words: "συνώνυμα" },
  { label: "Ρυθμίσεις: Analytics", href: "/admin/settings/analytics", words: "google meta pixel" },
  { label: "Ρυθμίσεις: Διαχειριστές", href: "/admin/settings/users", words: "χρήστες κωδικός" },
];

const BOTTOM_BAR = [
  { label: "Παραγγελίες", href: "/admin/orders", icon: "orders" },
  { label: "Προϊόντα", href: "/admin/products", icon: "products" },
  { label: "Νέο", href: "/admin/products/new", icon: "plus" },
  { label: "Απόθεμα", href: "/admin/inventory", icon: "stock" },
] as const;

type BarIconName = (typeof BOTTOM_BAR)[number]["icon"] | "menu";

/** 20px line icons in the admin's monochrome style: stroke only, currentColor. */
function BarIcon({ name }: { name: BarIconName }) {
  const paths: Record<BarIconName, React.ReactNode> = {
    orders: <path d="M4 4h12l-1 12H5L4 4Zm3 0a3 3 0 0 1 6 0" />,
    products: <path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5v-7Zm0 0L10 10l7-3.5M10 10v7" />,
    plus: (
      <>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 7v6M7 10h6" />
      </>
    ),
    stock: <path d="M3 16h14M5 16V9h3v7M9 16V5h3v11M13 16v-5h3v5" />,
    menu: <path d="M3 5h14M3 10h14M3 15h14" />,
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {paths[name]}
    </svg>
  );
}

function isActive(pathname: string, item: NavItem): boolean {
  return item.exact ? pathname === item.href : pathname.startsWith(item.href);
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-6">
      {NAV.map((group) => (
        <div key={group.title || "root"}>
          {group.title && (
            <div className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
              {group.title}
            </div>
          )}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-md px-3 py-1.5 text-sm transition-colors duration-120 ${
                      active
                        ? "bg-surface-strong font-medium text-ink"
                        : "text-ink-muted hover:bg-surface hover:text-ink"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AdminShell({
  children,
  adminName,
  adminRole,
  storeName,
  logout,
}: {
  children: ReactNode;
  adminName: string;
  adminRole: string;
  storeName: string;
  logout: () => Promise<void>;
}) {
  const pathname = usePathname() ?? "/admin";
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // By physical key as well: on a Greek keyboard layout Ctrl+K is «κ».
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === "KeyK" || e.key === "k")) {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-surface/40">
      {searchOpen && <AdminQuickSearch screens={SCREENS} onClose={closeSearch} />}

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-bg lg:flex">
        <div className="flex h-14 items-center border-b border-border px-5">
          <Link href="/admin" className="font-display text-lg tracking-tight">
            {storeName}
            <span className="ml-1.5 align-middle text-[10px] font-medium tracking-wider text-ink-muted uppercase">
              Admin
            </span>
          </Link>
        </div>
        <div className="px-3 pt-4">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-ink-muted transition-colors hover:border-ink hover:text-ink"
          >
            <SearchIcon className="h-4 w-4 shrink-0" />
            Αναζήτηση
            <kbd className="ml-auto font-sans text-xs">Ctrl K</kbd>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-5">
          <NavLinks pathname={pathname} />
        </div>
        <div className="border-t border-border px-3 py-3">
          <div className="px-3 pb-2">
            <div className="truncate text-sm font-medium text-ink">{adminName}</div>
            <div className="text-xs text-ink-muted">
              {adminRole === "owner" ? "Ιδιοκτήτης" : "Προσωπικό"}
            </div>
          </div>
          <Link
            href="/"
            className="block rounded-md px-3 py-1.5 text-sm text-ink-muted transition-colors hover:bg-surface hover:text-ink"
          >
            Προβολή καταστήματος →
          </Link>
          <form action={logout}>
            <button
              type="submit"
              className="w-full rounded-md px-3 py-1.5 text-left text-sm text-ink-muted transition-colors hover:bg-surface hover:text-ink"
            >
              Αποσύνδεση
            </button>
          </form>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-bg px-4 lg:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Άνοιγμα μενού διαχείρισης"
          className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface hover:text-ink"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <Link href="/admin" className="font-display text-base">
          {storeName} <span className="text-xs text-ink-muted uppercase">Admin</span>
        </Link>
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Αναζήτηση παντού"
          className="ml-auto rounded-md p-2 text-ink-muted transition-colors hover:bg-surface hover:text-ink"
        >
          <SearchIcon className="h-5 w-5" />
        </button>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Κλείσιμο μενού"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-ink/20"
          />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col bg-bg">
            <div className="flex h-14 items-center justify-between border-b border-border px-5">
              <span className="font-display text-base">Μενού</span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Κλείσιμο"
                className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-5">
              <NavLinks pathname={pathname} onNavigate={() => setMenuOpen(false)} />
            </div>
            <div className="border-t border-border px-3 py-3">
              <form action={logout}>
                <button type="submit" className="w-full px-3 py-1.5 text-left text-sm text-ink-muted">
                  Αποσύνδεση
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* pb on phones/tablets: room for the bottom bar below, so the last
          button on every page is never hidden behind it. */}
      <main className="pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-60">
        <div className="mx-auto max-w-[80rem] px-4 py-6 md:px-8 md:py-8">{children}</div>
      </main>

      {/* Phone/tablet bottom bar: the screens used from the shop floor, one
          tap away. Everything else stays in the ☰ drawer. */}
      <nav
        aria-label="Γρήγορη πλοήγηση"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {BOTTOM_BAR.map((item) => {
            const active =
              item.href === "/admin/products"
                ? pathname.startsWith("/admin/products") && pathname !== "/admin/products/new"
                : pathname.startsWith(item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${
                    active ? "font-medium text-ink" : "text-ink-muted"
                  }`}
                >
                  <BarIcon name={item.icon} />
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Άνοιγμα μενού διαχείρισης"
              className="flex h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] text-ink-muted"
            >
              <BarIcon name="menu" />
              Μενού
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
