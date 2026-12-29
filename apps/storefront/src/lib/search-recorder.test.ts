import { describe, expect, it } from "vitest";
import { createSearchRecorder, isRecordableTerm } from "@/lib/search-recorder";

function record(run: (r: ReturnType<typeof createSearchRecorder>) => void) {
  const sent: Array<[string, boolean]> = [];
  run(createSearchRecorder((term, opened) => sent.push([term, opened])));
  return sent;
}

describe("createSearchRecorder", () => {
  it("counts a word typed letter by letter once", () => {
    expect(record((r) => { r.settled("τη"); r.settled("τηγ"); r.settled("τηγάνι"); r.finish(); }))
      .toEqual([["τηγάνι", false]]);
  });

  it("keeps the full word when it is deleted before the box closes", () => {
    expect(record((r) => { r.settled("φούρνος"); r.settled("φού"); r.finish(); }))
      .toEqual([["φούρνος", false]]);
  });

  it("counts a second, different search separately", () => {
    expect(record((r) => { r.settled("τηγάνι"); r.settled("τη"); r.settled("κουβάς"); r.finish(); }))
      .toEqual([["τηγάνι", false], ["κουβάς", false]]);
  });

  it("uses the exact submitted text, and sends nothing more on close", () => {
    expect(record((r) => { r.settled("τηγάνιι"); r.finish("τηγάνι", true); r.finish(); }))
      .toEqual([["τηγάνι", true]]);
  });

  it("records a search submitted before any suggestion arrived", () => {
    expect(record((r) => r.finish("καμινέτο"))).toEqual([["καμινέτο", false]]);
  });

  it("sends nothing when nothing was searched", () => {
    expect(record((r) => r.finish())).toEqual([]);
  });
});

describe("isRecordableTerm", () => {
  it.each(["τηγάνι", "00085", "5201234567890", "λάστιχο 3/4", "20cm"])("keeps %s", (t) =>
    expect(isRecordableTerm(t)).toBe(true));
  it.each(["α", "a@b.gr", "6912345678", "+30 691 234 5678", "2810 123456", "123456789", "---", "x".repeat(61)])(
    "drops %s", (t) => expect(isRecordableTerm(t)).toBe(false));
});
