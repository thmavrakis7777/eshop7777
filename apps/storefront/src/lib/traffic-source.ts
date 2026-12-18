/**
 * Where an order came from (owner, 2026-12-18: «από πού μας βρήκαν;»).
 *
 * Google Analytics only sees visitors who accept cookies, so on its own it
 * can't answer that for every order. Instead the first page a visitor opens
 * in a tab records one coarse label ("google", "facebook", "direct"...) in
 * sessionStorage (TrafficSourceRecorder), and checkout sends it with the
 * order. Only a channel name: no visitor id, nothing that follows the person
 * across visits or sites, gone when the tab closes.
 */

export const TRAFFIC_SOURCE_KEY = "mavrakishome:source";

const SEARCH_ENGINES: Array<[RegExp, string]> = [
  [/(^|\.)google\./, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo"],
  [/(^|\.)yahoo\./, "yahoo"],
];
const SOCIAL: Array<[RegExp, string]> = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)pinterest\./, "pinterest"],
];
const AI: Array<[RegExp, string]> = [
  [/(^|\.)(chatgpt\.com|openai\.com)$/, "ai:chatgpt"],
  [/(^|\.)perplexity\.ai$/, "ai:perplexity"],
  [/(^|\.)gemini\.google\.com$/, "ai:gemini"],
  [/(^|\.)copilot\.microsoft\.com$/, "ai:copilot"],
  [/(^|\.)claude\.ai$/, "ai:claude"],
];

function clean(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9.:_-]/g, "").slice(0, 60);
}

/**
 * The label for a landing, or null when the visit started on our own pages
 * (an internal link opened in a new tab: no new information, keep whatever
 * the tab already had).
 */
export function classifyTrafficSource(input: { referrer: string; search: string; ownHost: string }): string | null {
  const params = new URLSearchParams(input.search);
  const utm = params.get("utm_source");
  if (utm && clean(utm)) return `utm:${clean(utm)}`;
  if (params.has("gclid") || params.has("gbraid") || params.has("wbraid")) return "google-ads";
  if (params.has("fbclid")) return "facebook";

  if (!input.referrer) return "direct";
  let host: string;
  try {
    host = new URL(input.referrer).hostname.toLowerCase();
  } catch {
    return "direct";
  }
  const own = input.ownHost.toLowerCase().replace(/^www\./, "");
  if (host === own || host.endsWith(`.${own}`)) return null;

  // AI before search engines: gemini.google.com would otherwise read as Google.
  for (const [re, label] of [...AI, ...SEARCH_ENGINES, ...SOCIAL]) if (re.test(host)) return label;
  return `ref:${clean(host.replace(/^www\./, ""))}`;
}

/** Server-side: whatever the browser sent, only a short, plain label is stored. */
export function normalizeTrafficSource(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = clean(raw);
  return v ? v : null;
}

/** For the admin: the stored label in plain Greek. */
export function trafficSourceLabel(source: string | null): string {
  if (!source) return "Άγνωστη";
  const fixed: Record<string, string> = {
    google: "Google (αναζήτηση)",
    "google-ads": "Google Ads",
    bing: "Bing",
    duckduckgo: "DuckDuckGo",
    yahoo: "Yahoo",
    facebook: "Facebook",
    instagram: "Instagram",
    tiktok: "TikTok",
    youtube: "YouTube",
    pinterest: "Pinterest",
    direct: "Απευθείας (πληκτρολόγηση / σελιδοδείκτης / εφαρμογή)",
    "ai:chatgpt": "ChatGPT",
    "ai:perplexity": "Perplexity",
    "ai:gemini": "Gemini",
    "ai:copilot": "Copilot",
    "ai:claude": "Claude",
  };
  if (fixed[source]) return fixed[source];
  if (source.startsWith("utm:")) return `Καμπάνια: ${source.slice(4)}`;
  if (source.startsWith("ref:")) return `Σύνδεσμος από ${source.slice(4)}`;
  return source;
}
