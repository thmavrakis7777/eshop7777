import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "./search-params";

describe("parseSearchQuery", () => {
  it("trims, and survives a repeated or missing ?q=", () => {
    expect(parseSearchQuery("  σόμπα ")).toBe("σόμπα");
    expect(parseSearchQuery(["σόμπα", "κατσαρόλα"])).toBe("σόμπα");
    expect(parseSearchQuery(undefined)).toBe("");
  });

  it("caps the length", () => {
    expect(parseSearchQuery("α".repeat(5000))).toHaveLength(100);
  });
});
