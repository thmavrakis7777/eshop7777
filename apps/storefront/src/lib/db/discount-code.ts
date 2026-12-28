import "server-only";
import { randomBytes } from "node:crypto";
import type { Tx } from "@/lib/db/client";

// No 0/O/1/I — avoids a code that reads ambiguously when handwritten or
// read aloud (a real support-ticket source for the admin-created codes that
// live in the same table).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * An unused `PREFIX-XXXXXX` code for a system-issued coupon, or null if five
 * tries all clashed — astronomically unlikely in a 32^6 space, and callers
 * carry on without a coupon rather than fail over it. discount_code_key is
 * the real uniqueness guarantee.
 */
export async function newDiscountCode(tx: Tx, prefix: string): Promise<string | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    let candidate = `${prefix}-`;
    for (const b of randomBytes(6)) candidate += CODE_ALPHABET[b % CODE_ALPHABET.length];
    const [clash] = await tx<{ id: string }[]>`
      SELECT id FROM shop.discount WHERE lower(code) = lower(${candidate})`;
    if (!clash) return candidate;
  }
  return null;
}
