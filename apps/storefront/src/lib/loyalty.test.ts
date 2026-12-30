import { describe, expect, it } from "vitest";
import { LOYALTY_REWARD_MIN_SUBTOTAL_CENTS, loyaltyMinimumLabel } from "@/lib/loyalty";

describe("loyalty coupon terms", () => {
  it("names the minimum purchase of a new coupon", () => {
    expect(loyaltyMinimumLabel(LOYALTY_REWARD_MIN_SUBTOTAL_CENTS)).toBe("για μία αγορά από 60€");
  });
  it("says nothing for an older coupon without a minimum", () => {
    expect(loyaltyMinimumLabel(0)).toBeNull();
  });
});
