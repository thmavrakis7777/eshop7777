"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { QuickGroup, QuickHit } from "@/lib/admin/quick-search";
import { searchWords } from "@/lib/admin/search-words";
import { normalizeSearchText } from "@/lib/search";

const DEBOUNCE_MS = 200;
const LISTBOX_ID = "admin-quick-search";

/** An admin screen, findable by its name or by what is done there. */
export type QuickScreen = { label: string; href: string; words?: string };

function matchingScreens(screens: QuickScreen[], query: string): QuickGroup[] {
  const words = searchWords(query);
  const hits: QuickHit[] = screens
    .filter((s) => {
      const text = normalizeSearchText(`${s.label} ${s.words ?? ""}`);
      return words.every((w) => text.includes(w));
    })
    .slice(0, words.length === 0 ? screens.length : 5)
    .map((s) => ({ id: s.href, href: s.href, title: s.label, detail: null }));
  return hits.length > 0 ? [{ title: "Σελίδες του admin", hits, more: null }] : [];
}

/**
 * Search everything from any admin page (Ctrl+K or the search button):
 * products, orders, customers, categories, articles, coupons and the
 * admin's own screens. Mounted only while open, so it always starts empty.
 */
export function AdminQuickSearch({ screens, onClose }: { screens: QuickScreen[]; onClose: () => void }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<{ query: string; groups: QuickGroup[]; failed: boolean } | null>(null);
  const [active, setActive] = useState(0);

  const trimmed = query.trim();
  const searching = trimmed.length >= 2;
  const loading = searching && answer?.query !== trimmed;

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/admin/quick-search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        setAnswer({ query: trimmed, groups: (await res.json()) as QuickGroup[], failed: false });
      } catch {
        if (!controller.signal.aborted) setAnswer({ query: trimmed, groups: [], failed: true });
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, searching]);

  // The previous answer stays up, dimmed, until the next one arrives.
  const groups = [...(searching ? (answer?.groups ?? []) : []), ...matchingScreens(screens, trimmed)];
  const links = groups.flatMap((g) => [...g.hits.map((h) => h.href), ...(g.more ? [g.more] : [])]);
  const activeIndex = Math.min(active, links.length - 1);

  useEffect(() => {
    document.getElementById(`${LISTBOX_ID}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function go(href: string) {
    onClose();
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (links.length > 0) {
        setActive((activeIndex + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length);
      }
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // Enter pressed before the answer to what is typed: don't open a result
      // of the previous search.
      if (!loading && links[activeIndex]) go(links[activeIndex]);
    }
  }

  let index = -1;
  const option = (href: string, content: React.ReactNode, key: string) => {
    index += 1;
    const i = index;
    return (
      <a
        key={key}
        id={`${LISTBOX_ID}-${i}`}
        role="option"
        aria-selected={i === activeIndex}
        href={href}
        tabIndex={-1}
        onMouseMove={() => i !== activeIndex && setActive(i)}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          go(href);
        }}
        className={`flex min-h-11 items-center gap-3 rounded-md px-3 py-1.5 text-sm ${
          i === activeIndex ? "bg-surface-strong" : ""
        }`}
      >
        {content}
      </a>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Αναζήτηση παντού"
      onClose={onClose}
      onClick={(e) => e.target === dialogRef.current && onClose()}
      className="mx-auto mt-3 mb-auto w-[calc(100%-1.5rem)] max-w-xl rounded-lg border border-border bg-bg p-0 text-ink shadow-lg backdrop:bg-ink/30 sm:mt-[10vh]"
    >
      <div className="flex items-center gap-2 border-b border-border px-4">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          placeholder="Προϊόν, κωδικός, παραγγελία, πελάτης, κινητό…"
          aria-label="Αναζήτηση παντού"
          role="combobox"
          aria-expanded={links.length > 0}
          aria-controls={LISTBOX_ID}
          aria-activedescendant={links.length > 0 ? `${LISTBOX_ID}-${activeIndex}` : undefined}
          className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-muted"
        />
        <button type="button" onClick={onClose} className="px-1 py-2 text-xs text-ink-muted hover:text-ink">
          Κλείσιμο
        </button>
      </div>
      <div
        id={LISTBOX_ID}
        role="listbox"
        aria-label="Αποτελέσματα"
        aria-busy={loading}
        className={`max-h-[65svh] overflow-y-auto overscroll-contain p-2 ${loading ? "opacity-60" : ""}`}
      >
        {groups.map((g) => (
          <div key={g.title} role="group" aria-label={g.title} className="mb-2 last:mb-0">
            <div aria-hidden className="px-3 pt-2 pb-1 text-xs font-semibold text-ink-muted">
              {g.title}
            </div>
            {g.hits.map((h) =>
              option(
                h.href,
                <>
                  {h.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- same plain thumbnail as the product list: no billed image optimization
                    <img src={h.imageUrl} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-sm object-cover" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{h.title}</span>
                    {h.detail && <span className="block truncate text-xs text-ink-muted">{h.detail}</span>}
                  </span>
                </>,
                `${g.title}-${h.id}`
              )
            )}
            {g.more && option(g.more, <span className="text-ink-muted">Όλα τα αποτελέσματα →</span>, `${g.title}-more`)}
          </div>
        ))}
        {searching && !loading && answer?.failed && (
          <p role="alert" className="px-3 py-3 text-sm text-danger">
            Η αναζήτηση δεν ολοκληρώθηκε. Δοκίμασε ξανά ή ανανέωσε τη σελίδα.
          </p>
        )}
        {searching && !loading && !answer?.failed && groups.length === 0 && (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">Δεν βρέθηκε τίποτα για «{trimmed}».</p>
        )}
        {loading && groups.length === 0 && <p className="px-3 py-6 text-center text-sm text-ink-muted">Αναζήτηση…</p>}
      </div>
    </dialog>
  );
}
