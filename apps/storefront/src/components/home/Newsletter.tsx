"use client";

import Image from "next/image";
import Link from "@/components/ui/Link";
import { useState, useTransition } from "react";
import type { HomepageSection } from "@/lib/content-types";
import { subscribeToNewsletterAction } from "@/lib/actions/newsletter";
import { AfterPageLoad } from "@/components/ui/AfterPageLoad";
import { WithAvif } from "@/components/ui/AvifSource";

const DEFAULTS = {
  heading: "Μείνετε ενημερωμένοι",
  body: "Νέες αφίξεις, οδηγοί αγορών και αποκλειστικές προσφορές, απευθείας στο inbox σας.",
  ctaLabel: "Εγγραφή",
};

const MESSAGES = {
  subscribed: "Καλώς ήρθατε στην οικογένεια MAVRAKIS HOME! Θα μαθαίνετε πρώτοι για νέα προϊόντα και προσφορές.",
  already_subscribed: "Αυτό το email είναι ήδη μέλος της οικογένειας MAVRAKIS HOME.",
  error: "Κάτι πήγε στραβά. Παρακαλούμε δοκιμάστε ξανά.",
  consent: "Χρειαζόμαστε τη συναίνεσή σας για να σας εγγράψουμε στο newsletter.",
};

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
      setResult({ kind: "error", text: MESSAGES.consent });
      return;
    }
    setResult(undefined);
    startTransition(async () => {
      const res = await subscribeToNewsletterAction({ email, consent });
      if (!res.ok) {
        setResult({ kind: "error", text: MESSAGES.error });
        return;
      }
      if (res.status === "already_subscribed") {
        setResult({ kind: "error", text: MESSAGES.already_subscribed });
        return;
      }
      setResult({ kind: "success", text: MESSAGES.subscribed });
      setEmail("");
      setConsent(false);
    });
  }

  return (
    // Not container-shell — the dark background now runs edge to edge; the
    // heading/body/form inside already cap themselves individually
    // (max-w-md, max-w-sm) so nothing stretches just because the section can.
    <section className="mt-16 md:mt-24">
      <div className="relative overflow-hidden bg-ink px-6 py-12 text-center md:px-12 md:py-16">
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
            {/* Keeps the white copy readable over any uploaded image — the
                owner picks the picture, not the contrast ratio. */}
            <div className="absolute inset-0 bg-ink/70" aria-hidden="true" />
          </>
        )}
        <div className="relative">
          {eyebrow && <p className="mb-2 text-xs uppercase tracking-[0.2em] text-white/60">{eyebrow}</p>}
          <h2 className="font-display text-2xl text-white md:text-3xl">{heading}</h2>
          {body && <p className="mx-auto mt-2 max-w-md text-sm text-white/70">{body}</p>}
          <form onSubmit={handleSubmit} className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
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
                className="w-full rounded-sm border border-white/20 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/50 outline-none focus-visible:border-white disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isPending}
                className="shrink-0 rounded-sm bg-white px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-white/90 disabled:opacity-60"
              >
                {isPending ? "…" : ctaLabel}
              </button>
            </div>
            <label className="flex items-start gap-2 text-left text-xs text-white/60">
              <input
                type="checkbox"
                checked={consent}
                disabled={isPending}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 shrink-0"
              />
              <span>
                Θέλω να λαμβάνω ενημερωτικά email από το MAVRAKIS HOME. Δείτε την{" "}
                <Link href="/aporrito" className="underline hover:text-white">
                  Πολιτική Απορρήτου
                </Link>
                .
              </span>
            </label>
            {result && (
              <p role="status" className={`text-sm ${result.kind === "success" ? "text-white" : "text-red-300"}`}>
                {result.text}
              </p>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
