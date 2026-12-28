"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { Cart } from "@/lib/types";
import { newerCart } from "@/lib/cart-snapshot";

// What was just added, not a copy of it: the toast reads the title, photo and
// price off the shared cart's own line, so it can't disagree with the drawer.
type ToastState = { variantId: string; quantity: number } | null;

type CartUIContextValue = {
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toast: ToastState;
  showAddedToast: (variantId: string, quantity: number) => void;
  dismissToast: () => void;
  // The one copy of the cart the whole storefront reads — header badge,
  // drawer, /kalathi, /checkout. See CART_STATE_SPEC.md.
  cart: Cart | null;
  // Every server snapshot goes through here (action results, page renders,
  // background refreshes); the newer one wins, see lib/cart-snapshot.ts.
  receiveCart: (incoming: Cart | null) => void;
  // Optimistic local edits only (useCartController's quantity/removal
  // patches). Keeps the snapshot's fetchedAt, so the server's answer to the
  // same edit always replaces it.
  patchCart: (patch: (cart: Cart) => Cart) => void;
  // True while any optimistic cart edit is still waiting for the server.
  // Since SPD-09 those edits move the totals at once, so for that moment the
  // shown total is a prediction. /checkout's pay button waits it out, so it
  // only ever offers to charge a total the server has confirmed
  // (CART_TOTALS_SPEC.md §3.6). A count, not a flag: two lines can be in
  // flight at once, and the first answer mustn't unlock the button early.
  cartEditPending: boolean;
  beginCartEdit: () => void;
  endCartEdit: () => void;
};

const CartUIContext = createContext<CartUIContextValue | null>(null);

const TOAST_AUTO_DISMISS_MS = 6000;

export function CartUIProvider({ children }: { children: React.ReactNode }) {
  // Cart actions used to end in revalidatePath("/", "layout"): every add,
  // +/− or removal re-rendered and re-sent the whole current page (221 KB
  // on a product page) just so the header badge would update, and wiped the
  // router cache so every visible link prefetched again (Speed audit
  // PERF-003/SPD-08). The actions already return the full Cart, so the
  // browser keeps it here instead and every surface reads this copy.
  //
  // It starts empty: the layout no longer reads the cart cookie (that made
  // every page uncacheable, PAGE_CACHING_SPEC.md). SessionProvider, just
  // inside this one, fetches the cart once the page has loaded and hands it
  // in through receiveCart like every other snapshot. /kalathi and
  // /checkout still render their own server snapshot as before.
  const [cart, setCart] = useState<Cart | null>(null);

  const receiveCart = useCallback((incoming: Cart | null) => {
    setCart((prev) => newerCart(prev, incoming));
  }, []);

  const patchCart = useCallback((patch: (cart: Cart) => Cart) => {
    setCart((prev) => (prev ? patch(prev) : prev));
  }, []);

  const [editsInFlight, setEditsInFlight] = useState(0);
  const beginCartEdit = useCallback(() => setEditsInFlight((n) => n + 1), []);
  const endCartEdit = useCallback(() => setEditsInFlight((n) => Math.max(0, n - 1)), []);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback(() => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    setToast(null);
  }, []);

  const showAddedToast = useCallback((variantId: string, quantity: number) => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    setToast({ variantId, quantity });
    dismissTimer.current = setTimeout(() => setToast(null), TOAST_AUTO_DISMISS_MS);
  }, []);

  // The drawer shows everything the toast does, and on a phone the toast would
  // sit on top of its checkout button.
  const openDrawer = useCallback(() => {
    dismissToast();
    setIsDrawerOpen(true);
  }, [dismissToast]);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);

  // Every link inside CartDrawer already closes the drawer on click, because
  // this provider lives in RootLayout and a client-side navigation never
  // unmounts it (see the note on the drawer's checkout button). Browser
  // Back/Forward was the hole in that: it is a route change nothing clicked,
  // so the drawer rode along onto the destination page with `body { overflow:
  // hidden }` still applied — measured on /kouzina with the drawer open,
  // history.back() landed on / still covered and still unscrollable, which is
  // a page the shopper cannot use at all.
  //
  // Watching the pathname covers both cases at once — a clicked link and a
  // history entry are the same signal here — and it is the same render-time
  // reset Header uses for its own overlays, rather than a second, differently
  // -shaped route watcher. Add-to-cart still opens the drawer: that path
  // (useQuickAdd → openDrawer/showAddedToast) changes no route.
  const pathname = usePathname();
  const [lastPathname, setLastPathname] = useState(pathname);
  if (lastPathname !== pathname) {
    setLastPathname(pathname);
    if (isDrawerOpen) setIsDrawerOpen(false);
    // Same for the toast: on /kalathi and /checkout it would cover the
    // buttons at the bottom of a phone screen.
    if (toast) setToast(null);
  }

  return (
    <CartUIContext.Provider
      value={{
        isDrawerOpen,
        openDrawer,
        closeDrawer,
        toast,
        showAddedToast,
        dismissToast,
        cart,
        receiveCart,
        patchCart,
        cartEditPending: editsInFlight > 0,
        beginCartEdit,
        endCartEdit,
      }}
    >
      {children}
    </CartUIContext.Provider>
  );
}

export function useCartUI(): CartUIContextValue {
  const ctx = useContext(CartUIContext);
  if (!ctx) throw new Error("useCartUI must be used within a CartUIProvider");
  return ctx;
}
