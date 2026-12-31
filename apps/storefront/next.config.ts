import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { HTML_LIMITED_BOTS } from "./src/lib/seo-bots";
import { buildContentSecurityPolicy } from "./src/lib/content-security-policy";
import { sentryIngestOrigin } from "./src/lib/observability/sentry-csp";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { buildCategoryQueryRewrites, buildDynamicListingRewrites, reservedFirstSegments } from "./src/lib/category-rewrites";
import { CATEGORY_QUERY_KEYS } from "./src/lib/search-params";

// The app's own top-level route folders, read at build time, so the category
// query rewrites (rewrites() below) can never claim one of them — a route
// added later is excluded without anyone remembering to list it.
// cwd, not __dirname: next build and next dev both run with the project
// folder as cwd, and __dirname is not defined if the config loads as ESM.
const appDir = join(process.cwd(), "src", "app");
const appFolderNames = [appDir, join(appDir, "(storefront)")].flatMap((dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
);

// Security headers, the Content-Security-Policy included. The CSP used to be
// built per request in src/proxy.ts around a nonce, which kept every page
// from being cached; it is one fixed policy now (src/lib/content-security-
// policy.ts explains the trade, PAGE_CACHING_SPEC.md B1). Headers set here
// are part of the cached response, so a CDN-served page carries the same
// policy as a freshly rendered one. Strict-Transport-Security is left to the
// hosting layer (Vercel adds it automatically for production https
// deployments).
//
// The image origin is read the same way as the remotePatterns below; the
// Sentry origin through the same helper the SDK's own initialisation uses,
// so the policy and the SDK can never disagree about it.
const contentSecurityPolicy = buildContentSecurityPolicy({
  isDev: process.env.NODE_ENV === "development",
  supabaseImageOrigin: (() => {
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
      return url ? new URL(url).origin : null;
    } catch {
      return null;
    }
  })(),
  sentryConnectOrigin: sentryIngestOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN),
});

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

// Product photos live in Supabase Storage (lib/storage/urls.ts derives the
// public URL from NEXT_PUBLIC_SUPABASE_URL) — no real photography exists yet
// (publicImageUrl returns null until it's configured, and every image
// consumer already falls back to PlaceholderTile), but this pattern needs to
// be in place before the first real upload, not discovered as a broken-image
// bug after.
const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [];
// .trim(): a pasted dashboard env var can carry a trailing newline (confirmed
// live) — new URL() already tolerates that here, but trimming keeps this
// consistent with the same guard in lib/storage/urls.ts and upload.ts.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
if (supabaseUrl) {
  const parsed = new URL(supabaseUrl);
  remotePatterns.push({
    protocol: "https",
    hostname: parsed.hostname,
    pathname: "/storage/v1/object/public/**",
  });
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Googlebot gets every page's title, description and canonical in <head>
  // instead of streamed into <body>; see src/lib/seo-bots.ts.
  htmlLimitedBots: HTML_LIMITED_BOTS,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // A category URL with a sort, page or filter goes to the uncached /filtra
  // copy of the route; the plain URL stays a cached page. See
  // src/lib/category-rewrites.ts and PAGE_CACHING_SPEC.md (B3).
  async rewrites() {
    return {
      beforeFiles: buildDynamicListingRewrites(CATEGORY_QUERY_KEYS),
      afterFiles: buildCategoryQueryRewrites(CATEGORY_QUERY_KEYS, reservedFirstSegments(appFolderNames)),
      fallback: [],
    };
  },
  // Category SEO taxonomy fix (see scratch/seo-taxonomy-*.sql): 3 main
  // categories had slugs left over from a previous name (ΚΗΠΟΣ/ΥΓΡΑΕΡΙΟ/
  // ΕΡΓΑΛΕΙΑ), and 8 legacy subcategories that were never part of the
  // approved taxonomy were deleted outright rather than kept. These 301s
  // point already-indexed URLs at the closest surviving page instead of
  // breaking them: the 3 renamed-slug parents' remaining children first
  // (before the parent's own catch-all, so Next.js's first-match-wins
  // doesn't send a deleted child down the wrong path), then the deleted
  // leaves that hung directly off ΚΟΥΖΙΝΑ/ΜΠΑΝΙΟ/ΚΗΠΟΣ (slugs unchanged,
  // so only the deleted leaf itself needs a rule).
  async redirects() {
    return [
      // Specific overrides MUST precede their catch-all counterpart below —
      // Next.js uses first-match-wins, and these 2 children were deleted
      // (not moved), so the general /eidi-spitiou/:path* rule would
      // otherwise send them to a page that doesn't exist.
      { source: "/eidi-spitiou/diakosmisi", destination: "/spiti-organosi", permanent: true },
      { source: "/eidi-spitiou/yfasmata-spitiou", destination: "/spiti-organosi", permanent: true },
      { source: "/eidi-spitiou", destination: "/ergaleia", permanent: true },
      { source: "/eidi-spitiou/:path*", destination: "/ergaleia/:path*", permanent: true },
      { source: "/katharismos/plysimo-siderosma", destination: "/spiti-organosi", permanent: true },
      { source: "/katharismos/skoupes-ergaleia", destination: "/spiti-organosi", permanent: true },
      { source: "/katharismos", destination: "/spiti-organosi", permanent: true },
      { source: "/katharismos/:path*", destination: "/spiti-organosi/:path*", permanent: true },
      { source: "/kipos/exoterikos-choros", destination: "/kipos", permanent: true },
      { source: "/kouzina/axesouar-kouzinas", destination: "/kouzina", permanent: true },
      { source: "/banio/axesouar-baniou", destination: "/banio", permanent: true },
      { source: "/banio/petsetes-yfasmata", destination: "/banio", permanent: true },
      // Ηλεκτρολογικά kept its old "fotismos" ("lighting") slug when it was
      // renamed from Φωτισμός during the same taxonomy fix — cosmetic, but a
      // real mismatch. The exact rule comes first: `:path*` also matches zero
      // segments, so with the catch-all first /ergaleia/fotismos itself went
      // to "/ergaleia/ilektrologika/" and took a second redirect to drop the
      // trailing slash (seen live 2026-10-13).
      { source: "/ergaleia/fotismos", destination: "/ergaleia/ilektrologika", permanent: true },
      { source: "/ergaleia/fotismos/:path*", destination: "/ergaleia/ilektrologika/:path*", permanent: true },
      // «Προτεινόμενα» was replaced by «Best sellers» (2026-10-15). The old
      // page was in the sitemap and the Hero linked to it, so the URL may be
      // indexed or bookmarked.
      { source: "/protainomena", destination: "/best-sellers", permanent: true },
      // Two ΥΓΡΑΕΡΙΟ subcategories got new slugs when they were renamed, and
      // Search Console still listed the old URLs as indexed on 2026-10-25 —
      // both 404ed. Unlike products (shop.product_slug_redirect), a category
      // slug change leaves no redirect behind, so renamed categories need a
      // rule here.
      { source: "/ygraerio/kouzinakia-elafriou-typou", destination: "/ygraerio/kouzinakia-ypsilis-piesis", permanent: true },
      { source: "/ygraerio/oikiaka-kouzinakia", destination: "/ygraerio/oikiaka-kouzinakia-petrogkaz", permanent: true },
    ];
  },
  // AVIF first, WebP as the fallback modern format — next/image already
  // negotiates via the request's Accept header, this only adds AVIF to what
  // it's allowed to serve (WebP was already the framework default; AVIF was
  // not). Every `next/image` call site across the app gets this for free,
  // no per-component change needed.
  images: { remotePatterns, formats: ["image/avif", "image/webp"] },
  // Sentry's documented tree-shaking flags. @sentry/nextjs only sets them for
  // webpack builds, so under Turbopack the SDK shipped its whole tracing
  // stack (web-vitals, page-load spans, trace propagation) and its debug
  // logger to every visitor — ~23 KB gzip of the ~50 KB it added, for
  // features that are switched off anyway (performance monitoring is not
  // used; see lib/observability/sentry-client-options.ts). Error capture code
  // is not gated by either flag.
  //
  // Booleans, not "false": Next JSON-stringifies these values into the code,
  // so the string "false" would become a truthy string literal and remove
  // nothing.
  compiler: {
    define: {
      __SENTRY_TRACING__: false,
      __SENTRY_DEBUG__: false,
    },
  },
  // Every dashboard image upload is a Server Action, and Next rejects any
  // action body over 1 MB by default — so the "up to 5 MB" the upload code
  // promised was really 1 MB, and an ordinary phone photo (2–5 MB) failed
  // before reaching it (the largest of the 47 uploads so far was 763 KB).
  // 4.5 MB is Vercel's own ceiling for a function request body;
  // lib/storage/upload.ts caps a file at 4 MB, leaving room for the
  // multipart wrapping. Product photos are also shrunk in the browser
  // first (lib/admin/prepare-photo.ts), so they rarely come near this.
  experimental: {
    serverActions: { bodySizeLimit: "4.5mb" },
  },
};

// Sentry — browser error tracking (src/instrumentation-client.ts). This
// wrapper is what runs Sentry's build step: it injects the SDK's build-time
// values into instrumentation-client.ts and, when credentials exist, uploads
// source maps so stack traces read as real file/line/function names.
//
// Source maps are the part that could go wrong silently, so the relevant
// defaults are set explicitly instead of trusted:
//   - `disable` unless all three upload credentials exist. On a Turbopack
//     build the SDK otherwise turns productionBrowserSourceMaps on by itself,
//     and without a successful upload-and-delete those .map files would ship
//     in .next/static — the app's full original source, publicly downloadable.
//   - `deleteSourcemapsAfterUpload: true`. Documented as the default, but
//     @sentry/nextjs 10.74's code falls back to false when it is omitted.
// An upload that fails (Sentry outage, revoked token) is logged and the build
// carries on — a monitoring hiccup must never block deploying the shop.
//
// Server-side instrumentation is off explicitly: server errors stay with
// instrumentation.ts (log line + ERROR_ALERT_WEBHOOK_URL), and there is no
// server Sentry.init. These wrappers only exist for webpack builds — Turbopack
// ignores them — but a future `next build --webpack` must not quietly start
// wrapping every route.
const hasSentryUploadCredentials = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Upload maps for every client chunk, dependencies and Next internals
  // included, so no frame of a browser stack trace stays minified.
  widenClientFileUpload: true,
  sourcemaps: {
    disable: !hasSentryUploadCredentials,
    deleteSourcemapsAfterUpload: true,
  },
  // Don't send Sentry anonymous usage data about this project's builds.
  telemetry: false,
  // The route manifest only names performance-tracing transactions, which
  // are not used. Left on, it ships every route pattern (/admin ones
  // included) to every visitor in the client bundle for nothing.
  routeManifestInjection: false,
  webpack: {
    autoInstrumentServerFunctions: false,
    autoInstrumentMiddleware: false,
    autoInstrumentAppDirectory: false,
  },
});
