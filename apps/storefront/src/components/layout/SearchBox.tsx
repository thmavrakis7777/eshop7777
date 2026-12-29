"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Product } from "@/lib/types";
import { SearchIcon } from "@/components/ui/Icons";
import { SearchResultRow } from "@/components/layout/SearchResultRow";
import { SearchCallUs, SuggestedProducts } from "@/components/layout/SearchSuggestions";
import { normalizeSearchText } from "@/lib/search";
import { createSearchRecorder } from "@/lib/search-recorder";

const MIN_QUERY_LENGTH = 2;
// Was 250 ms while suggestions were a server action: Next sends those one
// at a time, so a shorter wait only queued more of them. They are a
// cancellable GET now (app/api/search/route.ts, SPD-10).
const DEBOUNCE_MS = 150;
const LISTBOX_ID = "search-listbox";

// Counts the finished search for Admin → Στατιστικά. A beacon: it never
// delays typing or navigation, and still leaves when the page closes.
function sendSearch(term: string, opened: boolean) {
  navigator.sendBeacon?.("/api/search/log", JSON.stringify({ q: term, opened }));
}

// Live-results dropdown backed by lib/search.ts's Greek-aware ranked search
// (see lib/data/products.ts's searchProducts()) — the same function powering
// the full /anazitisi results page, not a second search implementation.
// Combobox keyboard pattern mirrors AddressAutocomplete.tsx (role, virtual
// aria-activedescendant navigation via arrow keys, real Tab flow into each
// row's own focusable controls) rather than inventing a new one.
export function SearchBox({ onNavigate, phone = null }: { onNavigate?: () => void; phone?: string | null }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestId = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  // Answers already fetched while this panel is open, keyed by the
  // normalized query: backspacing or retyping shows them at once, with no
  // wait and no request. Lives exactly as long as the panel — SearchBox
  // unmounts when it closes (Header.tsx) — so the next search starts from
  // fresh data and suggestions stay live across visits.
  const seenResults = useRef(new Map<string, Product[]>());
  const containerRef = useRef<HTMLDivElement>(null);
  const [recorder] = useState(() => createSearchRecorder(sendSearch));

  const trimmedQuery = query.trim();
  const belowMinLength = trimmedQuery.length < MIN_QUERY_LENGTH;

  // Below the threshold there's nothing to show — reset synchronously during
  // render (React's documented "adjust state during render" pattern, same
  // one used for CartDrawer's mount/exit flags) rather than an effect, so a
  // stray dropdown from a query the customer just backspaced out of never
  // lingers for a render.
  if (belowMinLength && (isOpen || isLoading || results.length > 0 || activeIndex !== -1)) {
    setIsOpen(false);
    setIsLoading(false);
    setResults([]);
    setActiveIndex(-1);
  }

  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    if (belowMinLength) return;

    const currentRequestId = ++requestId.current;
    // Sent normalized: every comparison in lib/search.ts normalizes anyway,
    // so the results are identical, and "Τηγ"/"τηγ" share one seen answer.
    const key = normalizeSearchText(trimmedQuery);
    const seen = seenResults.current.get(key);
    debounceTimer.current = setTimeout(
      async () => {
        let products = seen;
        if (!products) {
          setIsLoading(true);
          const controller = new AbortController();
          inFlight.current = controller;
          try {
            const res = await fetch(`/api/search?q=${encodeURIComponent(key)}`, { signal: controller.signal });
            if (!res.ok) throw new Error(`search ${res.status}`);
            products = (await res.json()) as Product[];
            seenResults.current.set(key, products);
          } catch {
            // Either cancelled by a newer keystroke (nothing to do — that
            // keystroke owns the dropdown now) or a real failure (offline,
            // server error). The server action this replaced left the
            // spinner running forever on a failure; now it stops, and the
            // dropdown closes rather than keep an older query's results
            // under the new one. Enter still reaches the full results page.
            if (currentRequestId === requestId.current) {
              setIsLoading(false);
              setIsOpen(false);
            }
            return;
          }
        }
        // Ignore a response for a keystroke that's since been superseded —
        // request B (a longer, more specific query) can resolve before an
        // earlier, shorter request A that's still in flight.
        if (currentRequestId !== requestId.current) return;
        recorder.settled(trimmedQuery);
        setResults(products);
        setIsOpen(true);
        setIsLoading(false);
        setActiveIndex(-1);
      },
      seen ? 0 : DEBOUNCE_MS
    );

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      // A newer keystroke (or the panel closing) makes this request
      // pointless — cancel it instead of letting it finish unread.
      inFlight.current?.abort();
    };
  }, [trimmedQuery, belowMinLength, recorder]);

  // Closing the panel, or the tab, ends the search in progress. After a
  // submit or an opened product there is nothing left to send.
  useEffect(() => {
    const finish = () => recorder.finish();
    window.addEventListener("pagehide", finish);
    return () => {
      window.removeEventListener("pagehide", finish);
      finish();
    };
  }, [recorder]);

  // Best sellers for the empty box and for "nothing found". Only when the
  // panel opens, never on page load; without them the box works as before.
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/search", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : []))
      .then((products: Product[]) => setSuggestions(products))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Closes on outside click — same pattern as AddressAutocomplete, and the
  // same real usability bar: a results list that stays open after the
  // customer clicks elsewhere in the page is a genuine nit, not a nice-to-have.
  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  function goToResultsPage() {
    if (!trimmedQuery) return;
    recorder.finish(trimmedQuery);
    setIsOpen(false);
    onNavigate?.();
    router.push(`/anazitisi?q=${encodeURIComponent(trimmedQuery)}`);
  }

  function goToProduct(product: Product) {
    recorder.finish(trimmedQuery, true);
    setIsOpen(false);
    onNavigate?.();
    router.push(`/proionta/${product.handle}`);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
      return;
    }
    if (!isOpen || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Enter" && activeIndex >= 0) {
      e.preventDefault();
      goToProduct(results[activeIndex]);
    }
  }

  const showDropdown = isOpen && !belowMinLength;
  const showSkeleton = isLoading && results.length === 0;
  const showNoResults = !isLoading && results.length === 0;

  return (
    <div ref={containerRef} className="relative">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          goToResultsPage();
        }}
        className="flex items-center gap-3 rounded-md border border-border px-4 py-2.5 focus-within:border-accent"
      >
        {isLoading ? (
          <span
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-border border-t-ink-muted"
          />
        ) : (
          <SearchIcon className="h-4 w-4 shrink-0 text-ink-muted" />
        )}
        <label htmlFor="site-search" className="sr-only">
          Αναζήτηση προϊόντων με όνομα ή κωδικό
        </label>
        <input
          id="site-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => results.length > 0 && setIsOpen(true)}
          placeholder="Τι ψάχνετε; π.χ. καμινέτο ή κωδικό"
          // 16px below lg: iOS Safari zooms the whole page into any focused
          // field with smaller text and stays zoomed, cutting off the results.
          // The placeholder and line height keep the 14px look.
          className="w-full bg-transparent text-base/5 outline-none placeholder:text-sm placeholder:text-ink-muted lg:text-sm"
          autoFocus
          autoComplete="off"
          role="combobox"
          aria-expanded={showDropdown}
          aria-autocomplete="list"
          aria-controls={LISTBOX_ID}
          aria-activedescendant={activeIndex >= 0 ? `${LISTBOX_ID}-option-${activeIndex}` : undefined}
        />
      </form>

      {/* Silent visually — announces the outcome of each debounced search for
          a screen-reader user, since the dropdown's appearance otherwise has
          no other cue. */}
      <p role="status" aria-live="polite" className="sr-only">
        {showDropdown && !isLoading
          ? results.length === 0
            ? `Δεν βρέθηκαν προϊόντα για «${trimmedQuery}».`
            : `${results.length} αποτελέσματα αναζήτησης.`
          : ""}
      </p>

      {belowMinLength && suggestions.length > 0 && (
        <div className="mt-3 max-h-[60svh] overflow-y-auto overscroll-contain">
          <SuggestedProducts products={suggestions} onNavigate={() => onNavigate?.()} />
        </div>
      )}

      {showDropdown && (
        <div
          id={LISTBOX_ID}
          // overscroll-contain, matching the mega-menu panel and the cart
          // drawer: the rows are tall enough now that a full six-result list
          // really does overflow the cap on a phone, and without this a
          // wheel/touch scroll that reaches the end of the list chains
          // straight into scrolling the page behind it instead — page-level
          // scrolling silently taking over from the list's own is exactly
          // what makes results feel unreachable. It matters more here than
          // it used to precisely because the list now actually scrolls.
          //
          // svh, not vh, for the cap. This panel hangs off a sticky header,
          // so the page cannot be scrolled to bring its bottom edge into
          // view — whatever falls below the fold is unreachable, full stop.
          // `vh` is the LARGE viewport (mobile browser chrome retracted), so
          // sizing against it overhangs the actually-visible area by roughly
          // the toolbar height on a phone; measured at 375x812 the list's
          // bottom edge sat at 755px, past where a real Safari toolbar
          // leaves off. `svh` is the small viewport — the one that is always
          // visible — which is the conservative choice a never-clip cap
          // wants. Deliberately not `dvh` (globals.css's hero preference):
          // dvh tracks the bar and so can still exceed what is on screen
          // mid-retraction. Desktop is unaffected: with no dynamic toolbar,
          // svh and vh are the same number there.
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[70svh] overflow-y-auto overscroll-contain rounded-md border border-border bg-bg shadow-lg"
        >
          {showSkeleton ? (
            <div className="grid px-3 py-1 sm:px-4 lg:grid-cols-2 lg:gap-x-8" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                // Same box the real row now uses, and the same two columns
                // from lg up, so the list does not visibly resize under the
                // shopper when results land.
                <div key={i} className={`items-center gap-3 py-3 ${i === 3 ? "hidden lg:flex" : "flex"}`}>
                  <div className="h-14 w-14 shrink-0 animate-pulse rounded-md bg-surface sm:h-20 sm:w-20" />
                  <div className="flex flex-1 flex-col gap-2">
                    <div className="h-3 w-2/3 animate-pulse rounded-sm bg-surface" />
                    <div className="h-2.5 w-1/3 animate-pulse rounded-sm bg-surface" />
                  </div>
                </div>
              ))}
            </div>
          ) : showNoResults ? (
            <>
              <div className="px-2 pb-3 pt-5 text-center">
                <p className="text-sm text-ink">Δεν βρήκαμε προϊόντα για «{trimmedQuery}»</p>
                <SearchCallUs phone={phone} />
              </div>
              <SuggestedProducts
                products={suggestions}
                onNavigate={() => {
                  setIsOpen(false);
                  onNavigate?.();
                }}
              />
            </>
          ) : (
            <>
              {/* Two columns from lg up: the panel is as wide as the search
                  bar, and one full-width row left the price and «+» ~1000px
                  from the name on a large monitor — too far to read across
                  or to tell which product the button adds. Rows draw their
                  own borders (divide-y can't do a grid); -mb-px lays the
                  last row's bottom border onto the «see all» link's top
                  border so the two never double up. Arrow keys still walk
                  the results in reading order. */}
              <ul
                role="listbox"
                className={`-mb-px grid lg:grid-cols-2 ${isLoading ? "opacity-60" : ""}`}
              >
                {results.map((product, i) => (
                  <SearchResultRow
                    key={product.id}
                    product={product}
                    optionId={`${LISTBOX_ID}-option-${i}`}
                    active={i === activeIndex}
                    onNavigate={() => {
                      recorder.finish(trimmedQuery, true);
                      setIsOpen(false);
                      onNavigate?.();
                    }}
                  />
                ))}
              </ul>
              <button
                type="button"
                onClick={goToResultsPage}
                className="block w-full border-t border-border px-4 py-3 text-left text-sm font-medium text-accent hover:underline"
              >
                Δείτε όλα τα αποτελέσματα για «{trimmedQuery}» →
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
