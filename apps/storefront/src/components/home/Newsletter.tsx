"use client";

import Image from "next/image";
import Link from "@/components/ui/Link";
import { useId, useState, useTransition } from "react";
import type { HomepageSection } from "@/lib/content-types";
import { subscribeToNewsletterAction } from "@/lib/actions/newsletter";
import { AfterPageLoad } from "@/components/ui/AfterPageLoad";
import { WithAvif } from "@/components/ui/AvifSource";
import { COUPON_BAND_ID } from "@/lib/coupon-band";
import {
  NEWSLETTER_MESSAGES,
  WELCOME_COUPON_MIN_LABEL,
  WELCOME_COUPON_TERMS,
  WELCOME_COUPON_VALUE_LABEL,
} from "@/lib/welcome-coupon";

const DEFAULTS = {
  heading: "Εγγραφείτε στο Newsletter μας",
  body: "Μάθετε πρώτοι τις προσφορές μας!",
  ctaLabel: "Θέλω το κουπόνι",
};

const CONSENT_NEEDED = "Χρειαζόμαστε τη συναίνεσή σας για να σας εγγράψουμε στο newsletter.";

/**
 * The newsletter signup, presented as its welcome coupon. The homepage places
 * it as a section with the owner's copy; every other page gets it above the
 * footer (FooterCouponBand). The headline and the coupon come from the same
 * constants the coupon is issued with; the CMS copy supports them.
 */
export function Newsletter({ section }: { section?: HomepageSection } = {}) {
  const eyebrow = section?.eyebrow?.trim();
  const heading = section?.heading?.trim() || DEFAULTS.heading;
  const body = section?.body?.trim() || DEFAULTS.body;
  const ctaLabel = section?.ctaLabel?.trim() || DEFAULTS.ctaLabel;
  const imageUrl = section?.imageUrl;

  const emailId = useId();
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; text: string } | undefined>();
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!consent) {
      setResult({ kind: "error", text: CONSENT_NEEDED });
      return;
    }
    setResult(undefined);
    startTransition(async () => {
      const res = await subscribeToNewsletterAction({ email, consent });
      if (!res.ok) {
        setResult({ kind: "error", text: res.error });
        return;
      }
      if (res.status === "already_subscribed" || res.status === "email_failed") {
        setResult({ kind: "error", text: NEWSLETTER_MESSAGES[res.status] });
        return;
      }
      setResult({ kind: "success", text: NEWSLETTER_MESSAGES[res.status] });
      setEmail("");
      setConsent(false);
    });
  }

  return (
    // Full width on purpose. data-coupon-band lets the footer close up
    // against it (Footer.tsx).
    <section id={COUPON_BAND_ID} data-coupon-band className="scroll-mt-(--header-height) mt-16 md:mt-24">
      <div className="relative overflow-hidden bg-accent px-5 py-8 text-white md:px-12 md:py-14">
        {imageUrl && (
          <>
            {/* Below the fold everywhere — waits for the first screen. */}
            <AfterPageLoad placeholderClassName="absolute inset-0">
              {/* unoptimized = the stored file as-is, so its AVIF (when the
                  upload pipeline made one) is offered the same way as on
                  the other plain homepage images. */}
              <WithAvif src={imageUrl}>
                <Image
                  src={imageUrl}
                  alt={section?.imageAlt ?? ""}
                  fill
                  unoptimized
                  sizes="100vw"
                  className="object-cover"
                />
              </WithAvif>
            </AfterPageLoad>
            {/* Keeps the white copy readable over any uploaded image — the
                owner picks the picture, not the contrast ratio. */}
            <div className="absolute inset-0 bg-accent/85" aria-hidden="true" />
          </>
        )}
        <div className="relative mx-auto flex max-w-5xl flex-col items-center gap-6 md:flex-row md:justify-center md:gap-16">
          {/* The offer drawn as a tear-off coupon. The heading beside it says
              the same in words, so this is decoration to a screen reader. */}
          <div
            aria-hidden="true"
            className="relative w-full max-w-[17rem] shrink-0 overflow-hidden rounded-lg bg-bg text-center text-ink shadow-[0_12px_32px_rgba(0,0,0,0.25)] md:w-80 md:max-w-none md:-rotate-3"
          >
            <div className="px-6 pb-3 pt-4 md:pb-4 md:pt-6">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">Κουπόνι δώρο</p>
              <p className="mt-1 font-display text-7xl md:text-8xl font-bold leading-none text-accent">{WELCOME_COUPON_VALUE_LABEL}</p>
            </div>
            <div className="relative border-t-2 border-dashed border-border px-6 py-3 md:py-4">
              <span className="absolute -left-3 -top-[13px] h-6 w-6 rounded-full bg-accent" />
              <span className="absolute -right-3 -top-[13px] h-6 w-6 rounded-full bg-accent" />
              <p className="text-base font-semibold">για αγορές από {WELCOME_COUPON_MIN_LABEL}</p>
            </div>
          </div>

          <div className="w-full max-w-md text-center md:text-left">
            {eyebrow && <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em]">{eyebrow}</p>}
            <h2 className="font-display text-3xl font-semibold leading-tight md:text-4xl">
              Κερδίστε {WELCOME_COUPON_VALUE_LABEL} με την εγγραφή σας
            </h2>
            <p className="mt-2 text-sm">
              <span className="font-semibold">{heading}</span>
              {body && <span className="mt-0.5 block">{body}</span>}
            </p>
            {result?.kind === "success" ? (
              <p role="status" className="mt-6 rounded-sm bg-bg px-4 py-3 text-sm font-medium text-success">
                {result.text}
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <label htmlFor={emailId} className="sr-only">
                    Το email σας
                  </label>
                  <input
                    id={emailId}
                    type="email"
                    required
                    disabled={isPending}
                    placeholder="Το email σας"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-w-0 rounded-sm border border-transparent bg-bg px-4 py-3 text-base text-ink placeholder:text-ink-muted outline-none focus-visible:border-ink disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="shrink-0 rounded-sm bg-ink px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-ink/85 disabled:opacity-60"
                  >
                    {isPending ? "…" : ctaLabel}
                  </button>
                </div>
                {result && (
                  <p role="alert" className="rounded-sm bg-bg px-3 py-2 text-left text-sm text-danger">
                    {result.text}
                  </p>
                )}
                <label className="flex items-start gap-2 text-left text-xs">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={isPending}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
                  />
                  <span>
                    Θέλω να λαμβάνω ενημερωτικά email από το MAVRAKIS HOME. Δείτε την{" "}
                    <Link href="/aporrito" className="underline underline-offset-2">
                      Πολιτική Απορρήτου
                    </Link>
                    .
                  </span>
                </label>
                <p className="text-left text-xs">{WELCOME_COUPON_TERMS}</p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
