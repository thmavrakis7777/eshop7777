"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { COUPON_BAND_ID, hasCouponBand } from "@/lib/coupon-band";
import { WELCOME_COUPON_MIN_LABEL, WELCOME_COUPON_VALUE_LABEL } from "@/lib/welcome-coupon";

const SECONDS_EACH = 4;

const layer = "col-start-1 row-start-1 text-balance transition-[opacity,visibility] duration-500 motion-reduce:transition-none";
const shown = "visible opacity-100";
// `invisible`, not only transparent: the message that is not showing must not
// be clickable, focusable or read out.
const hidden = "invisible opacity-0";

/**
 * The owner's announcement taking turns with the welcome coupon (owner,
 * 2026-12-28). Both lie in the same grid cell, so the bar is always as tall
 * as the longer one and nothing below it moves when they swap. The server
 * renders the owner's text; the turns stop while it is hovered or focused.
 */
export function RotatingAnnouncement({ text }: { text: string }) {
  const withCoupon = hasCouponBand(usePathname());
  const [couponTurn, setCouponTurn] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!withCoupon || paused) return;
    const timer = setInterval(() => setCouponTurn((c) => !c), SECONDS_EACH * 1000);
    return () => clearInterval(timer);
  }, [withCoupon, paused]);

  const showCoupon = withCoupon && couponTurn;

  return (
    <div
      className="col-start-2 grid items-center justify-self-center text-center"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <p className={`${layer} ${showCoupon ? hidden : shown}`}>{text}</p>
      {withCoupon && (
        // On phones, narrow enough to wrap clear of the phone icon.
        <p className={`${layer} max-w-[calc(100vw-7rem)] justify-self-center sm:max-w-none ${showCoupon ? shown : hidden}`}>
          <a href={`#${COUPON_BAND_ID}`} className="underline-offset-2 hover:underline">
            <strong className="font-semibold text-white">Κουπόνι {WELCOME_COUPON_VALUE_LABEL}</strong> με την εγγραφή σας
            για αγορές από {WELCOME_COUPON_MIN_LABEL}
          </a>
        </p>
      )}
    </div>
  );
}
