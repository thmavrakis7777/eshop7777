import { sql } from "@/lib/db/client";

// Google Places calls allowed per SKU per month (see reservePlacesCall in
// lib/actions/address-autocomplete.ts): 1,000 under Google's free 10,000.
// Kept here, not in the "use server" file, which may only export functions.
export const PLACES_MONTHLY_CAP = 9000;

// The month as Google counts it: its free caps reset at midnight US Pacific.
export const placesMonthSql = () => sql`date_trunc('month', now() AT TIME ZONE 'America/Los_Angeles')::date`;

export type PlacesUsage = { autocomplete: number; details: number; cap: number };

/** This month's Google Places calls, for the admin dashboard. */
export async function getPlacesUsage(): Promise<PlacesUsage> {
  const rows = (await sql`
    SELECT sku, count FROM shop.places_monthly_usage WHERE month = ${placesMonthSql()}`) as unknown as Array<{
    sku: string;
    count: number;
  }>;
  const of = (sku: string) => Math.min(rows.find((r) => r.sku === sku)?.count ?? 0, PLACES_MONTHLY_CAP);
  return { autocomplete: of("autocomplete"), details: of("details"), cap: PLACES_MONTHLY_CAP };
}
