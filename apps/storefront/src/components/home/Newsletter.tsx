"use client";

import Image from "next/image";
import Link from "@/components/ui/Link";
import { useState, useTransition } from "react";
import type { HomepageSection } from "@/lib/content-types";
import { subscribeToNewsletterAction } from "@/lib/actions/newsletter";
import { AfterPageLoad } from "@/components/ui/AfterPageLoad";
import { WithAvif } from "@/components/ui/AvifSource";
import {
  NEWSLETTER_MESSAGES,
  WELCOME_COUPON_MIN_LABEL,
  WELCOME_COUPON_TERMS,
  WELCOME_COUPON_VALUE_LABEL,
} from "@/lib/welcome-coupon";

const DEFAULTS = {
  heading: "Μείνετε ενημερωμένοι",
  body: "Νέες αφίξεις, οδηγοί αγορών και αποκλειστικές προσφορές, απευθείας στο inbox σας.",
  ctaLabel: "Εγγραφή",
};

const CONSENT_NEEDED = "Χρειαζόμαστε τη συναίνεσή σας για να σας εγγράψουμε στο newsletter.";

export function Newsletter({ section }: { section?: HomepageSection } = {}) {
  const eyebrow = section?.eyebrow?.trim();
  const heading = section?.heading?.trim() || DEFAULTS.heading;
  const body = section?.body?.trim() || DEFAULTS.body;
  const ctaLabel = section?.ctaLabel?.trim() || DEFAULTS.ctaLabel;
  const imageUrl = section?.imageUrl;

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
    // Not container-shell — the background runs edge to edge; the
    // heading/body/form inside already cap themselves individually
    // (max-w-md, max-w-sm) so nothing stretches just because the section can.
    <section className="mt-16 md:mt-24">
      <div className="relative overflow-hidden bg-surface px-6 py-12 md:px-12 md:py-16">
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
                  // The box is now always the true viewport width, not
                  // container-shell's old ≤1152px cap.
                  sizes="100vw"
                  className="object-cover"
                />
              </WithAvif>
            </AfterPageLoad>
            {/* Keeps the dark copy readable over any uploaded image — the
                owner picks the picture, not the contrast ratio. */}
            <div className="absolute inset-0 bg-surface/85" aria-hidden="true" />
          </>
        )}
        <div className="relative mx-auto flex max-w-4xl flex-col items-center gap-8 md:flex-row md:justify-center md:gap-14">
          {/* The offer itself, drawn as a coupon. Its numbers come from the
              same constants the coupon is issued with, not from the CMS. */}
          <div className="w-full max-w-sm rounded-md border-2 border-dashed border-accent bg-bg px-8 py-7 text-center md:w-72 md:shrink-0">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-ink-muted">Δώρο εγγραφής</p>
            <p className="mt-1 font-display text-7xl font-semibold leading-none text-accent">{WELCOME_COUPON_VALUE_LABEL}</p>
            <p className="mt-3 text-sm font-medium text-ink">κουπόνι για αγορές από {WELCOME_COUPON_MIN_LABEL}</p>
          </div>

          <div className="w-full max-w-md text-center md:text-left">
            {eyebrow && <p className="mb-2 text-xs uppercase tracking-[0.2em] text-ink-muted">{eyebrow}</p>}
            <h2 className="font-display text-2xl text-ink md:text-3xl">{heading}</h2>
            {body && <p className="mt-2 text-sm text-ink-muted">{body}</p>}
            {result?.kind === "success" ? (
              <p role="status" className="mt-6 text-sm font-medium text-success">
                {result.text}
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-3">
                <div className="flex gap-2">
                  <label htmlFor="newsletter-email" className="sr-only">
                    Το email σας
                  </label>
                  <input
                    id="newsletter-email"
                    type="email"
                    required
                    disabled={isPending}
                    placeholder="Το email σας"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-w-0 rounded-sm border border-border bg-bg px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted outline-none focus-visible:border-ink disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="shrink-0 rounded-sm bg-ink px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent disabled:opacity-60"
                  >
                    {isPending ? "…" : ctaLabel}
                  </button>
                </div>
                <label className="flex items-start gap-2 text-left text-xs text-ink-muted">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={isPending}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 shrink-0"
                  />
                  <span>
                    Θέλω να λαμβάνω ενημερωτικά email από το MAVRAKIS HOME. Δείτε την{" "}
                    <Link href="/aporrito" className="underline hover:text-ink">
                      Πολιτική Απορρήτου
                    </Link>
                    .
                  </span>
                </label>
                <p className="text-left text-xs text-ink-muted">{WELCOME_COUPON_TERMS}</p>
                {result && (
                  <p role="alert" className="text-left text-sm text-danger">
                    {result.text}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
