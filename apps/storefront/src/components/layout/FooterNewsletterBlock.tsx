"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/ui/Link";
import { FooterNewsletterForm } from "./FooterNewsletterForm";
import { WELCOME_COUPON_MIN_LABEL, WELCOME_COUPON_TERMS, WELCOME_COUPON_VALUE_LABEL } from "@/lib/welcome-coupon";

/**
 * The footer's newsletter signup — left out on the homepage, whose own large
 * newsletter section sits right above the footer (owner, 2026-12-20: two
 * forms one under the other). The ISR homepage reports "/index" to
 * usePathname, so both spellings count.
 */
export function FooterNewsletterBlock({ headingClassName }: { headingClassName: string }) {
  const pathname = usePathname();
  if (pathname === "/" || pathname === "/index") return null;

  return (
    <div className="lg:w-[26rem] lg:shrink-0">
      <h3 className={headingClassName}>Newsletter</h3>
      <p className="mt-2 text-sm text-ink-muted">
        Εγγραφείτε και κερδίστε{" "}
        <strong className="font-semibold text-accent">κουπόνι {WELCOME_COUPON_VALUE_LABEL}</strong> για αγορές από{" "}
        {WELCOME_COUPON_MIN_LABEL}.
      </p>
      <FooterNewsletterForm className="mt-3 max-w-md" />
      <p className="mt-2 text-[11px] text-ink-muted">
        {WELCOME_COUPON_TERMS} Με την εγγραφή αποδέχεστε την{" "}
        <Link href="/aporrito" className="underline hover:text-ink">
          Πολιτική Απορρήτου
        </Link>
        .
      </p>
    </div>
  );
}
