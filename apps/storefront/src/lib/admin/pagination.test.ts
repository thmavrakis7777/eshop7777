import { describe, expect, it } from "vitest";
import { pageNumbers } from "@/lib/admin/pagination";

describe("pageNumbers", () => {
  it("lists every page when there are few", () => expect(pageNumbers(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]));
  it("skips the far pages", () => expect(pageNumbers(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]));
  it("shows a single missing page instead of dots", () => {
    expect(pageNumbers(4, 20)).toEqual([1, 2, 3, 4, 5, null, 20]);
    expect(pageNumbers(1, 20)).toEqual([1, 2, null, 20]);
    expect(pageNumbers(20, 20)).toEqual([1, null, 19, 20]);
  });
});
