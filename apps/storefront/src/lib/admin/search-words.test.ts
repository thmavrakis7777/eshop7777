import { describe, expect, it } from "vitest";
import { searchWords } from "@/lib/admin/search-words";

describe("searchWords", () => {
  it("matches singular and plural", () => {
    expect("γλαστρεσ").toContain(searchWords("Γλάστρα")[0]);
    expect("γλαστρα").toContain(searchWords("γλάστρες")[0]);
  });
  it("leaves codes, emails and short words alone", () =>
    expect(searchWords("00085 info@a.gr 20cm για")).toEqual(["00085", "info@a.gr", "20cm", "για"]));
  it("is empty for blank input", () => expect(searchWords("  ")).toEqual([]));
});
