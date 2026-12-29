import { NextRequest, NextResponse } from "next/server";
import { AdminAuthError, requireAdmin } from "@/lib/admin/auth";
import { quickSearch } from "@/lib/admin/quick-search";
import { parseSearchQuery } from "@/lib/search-params";

/** GET /admin/quick-search?q=… for AdminQuickSearch. Under /admin because the admin cookie is scoped to it. */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
  } catch (e) {
    if (e instanceof AdminAuthError) return NextResponse.json({ error: "auth" }, { status: 401 });
    throw e;
  }
  const groups = await quickSearch(parseSearchQuery(request.nextUrl.searchParams.get("q") ?? undefined));
  return NextResponse.json(groups, { headers: { "Cache-Control": "no-store" } });
}
