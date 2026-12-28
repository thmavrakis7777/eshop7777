"use client";

import { usePathname } from "next/navigation";
import { Newsletter } from "@/components/home/Newsletter";
import { hasCouponBand, isHomepage } from "@/lib/coupon-band";

/**
 * The welcome-coupon signup above the footer (owner, 2026-12-28) — except on
 * the homepage, which has its own, placed by the owner.
 */
export function FooterCouponBand() {
  const pathname = usePathname();
  return hasCouponBand(pathname) && !isHomepage(pathname) ? <Newsletter /> : null;
}
