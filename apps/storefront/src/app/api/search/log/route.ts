import { NextRequest } from "next/server";
import { checkRateLimit, rateLimitKey } from "@/lib/auth/session";
import { searchProducts } from "@/lib/data/products";
import { recordSearchTerm } from "@/lib/search-log";
import { isRecordableTerm } from "@/lib/search-recorder";

/**
 * POST /api/search/log — one finished search, sent by the search box with
 * sendBeacon (lib/search-recorder.ts), counted for Admin → Στατιστικά.
 *
 * The number of results is worked out here from the cached search catalogue,
 * not taken from the browser. Always answers 204: nobody is waiting for it,
 * and a failure here must never look like a failed search.
 *
 * Production only: localhost and preview deployments share the live database,
 * and test searches would be counted as customers'.
 */
const done = () => new Response(null, { status: 204 });

export async function POST(request: NextRequest) {
  if (process.env.VERCEL_ENV !== "production") return done();
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return done();

  try {
    const raw = await request.text();
    if (raw.length > 500) return done();
    const body = JSON.parse(raw) as { q?: unknown; opened?: unknown };
    const label = typeof body.q === "string" ? body.q.replace(/\s+/g, " ").trim() : "";
    if (!isRecordableTerm(label)) return done();
    if (!(await checkRateLimit(await rateLimitKey("search-log"), 100, 3600))) return done();

    const { count } = await searchProducts(label, { limit: 1 });
    await recordSearchTerm({ label, opened: body.opened === true, results: count });
  } catch (e) {
    console.error("[search-log]", e);
  }
  return done();
}
