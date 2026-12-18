import { AdminAuthError, auditLog, requireOwner } from "@/lib/admin/auth";
import { exportCustomersCsv } from "@/lib/admin/customers";

/**
 * «Εξαγωγή σε Excel» on the customer list. Owner-only and audit-logged:
 * the whole contact list leaving the system is a deliberate, recorded act
 * (GDPR), not something any staff login can do unnoticed.
 */
export async function GET() {
  let admin;
  try {
    admin = await requireOwner();
  } catch (e) {
    if (e instanceof AdminAuthError) return new Response("Δεν επιτρέπεται.", { status: 403 });
    throw e;
  }

  const { csv, count } = await exportCustomersCsv();
  await auditLog(admin.id, "customer.export", "customer", undefined, { count });

  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pelates-mavrakis-home-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
