/** Anchor of the welcome-coupon signup band; one per page. */
export const COUPON_BAND_ID = "kouponi";

// On the checkout form nothing should compete with placing the order, and the
// unsubscribe page is no place to ask again.
const WITHOUT_BAND = new Set(["/checkout", "/newsletter/apengrafi"]);

export function hasCouponBand(pathname: string): boolean {
  return !WITHOUT_BAND.has(pathname);
}

/** The ISR homepage reports "/index" to usePathname. */
export function isHomepage(pathname: string): boolean {
  return pathname === "/" || pathname === "/index";
}
