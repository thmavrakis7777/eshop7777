import { describe, expect, it } from "vitest";
import { isCheckoutIssue, issueForField } from "@/lib/checkout-issues";

describe("checkout issues", () => {
  it.each([
    ["checkout-email", "field:email"], ["checkout-last-name", "field:name"], ["checkout-phone", "field:phone"],
    ["checkout-street", "field:address"], ["checkout-city", "field:address"], ["checkout-postal-code", "field:postal"],
    ["billing-postal-code", "field:billing"], ["invoice-afm", "field:invoice"],
  ])("%s → %s", (id, code) => expect(issueForField(id)).toBe(code));
  it("accepts only known codes", () => {
    expect(isCheckoutIssue("no_shipping")).toBe(true);
    expect(isCheckoutIssue("toString")).toBe(false);
    expect(isCheckoutIssue("a@b.gr")).toBe(false);
  });
});
